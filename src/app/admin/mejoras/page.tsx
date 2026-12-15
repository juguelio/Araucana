import type { Prisma } from "@prisma/client";
import Link from "next/link";
import { AdminShell } from "@/components/admin-shell";
import { FilasContinuas } from "@/components/admin-list/scroll-continuo";
import { Paginador } from "@/components/admin-list/paginador";
import { hrefDePagina, leerPagina } from "@/lib/admin/list-order";
import { formatAuditDate } from "@/lib/audit/labels";
import { getCurrentOfficeUserOrRedirect } from "@/lib/auth/admin";
import { isAdminRole } from "@/lib/auth/roles";
import { prisma } from "@/lib/db/prisma";
import {
  categories, feedbackPath, feedbackScope, feedbackStatuses, feedbackStatusLabels, feedbackTicketPath,
  inbox, priorities, responsible, ticketNumber
} from "@/lib/feedback/tickets";
import { changeFeedbackStatus } from "./actions";
import { TicketActionForm } from "./forms";
import "./mejoras.css";

const pageSize = 20;
type Query = Record<string, string | string[] | undefined>;
type Filter = Prisma.FeedbackTicketWhereInput;

function duration(ms: number) {
  const hours = Math.floor(ms / 3600000);
  return hours < 1 ? "menos de 1 h" : hours < 48 ? hours + " h" : Math.floor(hours / 24) + " días";
}

export default async function FeedbackTicketsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const user = await getCurrentOfficeUserOrRedirect();
  const reviewer = isAdminRole(user.role);
  const scope = feedbackScope(user);
  const query = await searchParams;
  const params = new URLSearchParams();
  for (const key of ["tab", "view", "q", "status", "priority", "category", "module", "author", "owner"]) {
    const value = query[key];
    if (typeof value === "string" && value.trim()) params.set(key, value.trim().slice(0, 160));
  }
  function href(changes: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    return feedbackPath + "?" + next;
  }
  const board = params.get("view") === "board";
  const tab = params.get("tab") ?? "";
  const status = feedbackStatuses.find(s => s === params.get("status"));
  const q = params.get("q");
  const owner = params.get("owner");
  const author = params.get("author");
  const filters: Filter[] = [scope];
  if (tab === "mine") filters.push(inbox(user));
  if (tab === "created") filters.push({ authorId: user.id });
  if (tab === "closed") filters.push({ status: { in: ["APPROVED", "DISMISSED"] } });
  if (status) filters.push({ status });
  if (author) filters.push({ authorId: author });
  if (owner) filters.push({ OR: [
    { developerId: owner, status: { in: ["IN_REVIEW", "REOPENED"] } },
    { authorId: owner, status: "VALIDATION" }
  ] });
  for (const key of ["priority", "category", "module"]) {
    if (params.has(key)) filters.push({ [key]: params.get(key) });
  }
  if (q) {
    const search = { contains: q, mode: "insensitive" } as const;
    const number = Number(q.replace(/^#/, ""));
    filters.push({ OR: [
      { title: search }, { description: search }, { authorName: search },
      ...(Number.isInteger(number) && number > 0 && number <= 2147483647 ? [{ number }] : [])
    ] });
  }
  const where = { AND: filters };
  const now = Date.now();
  const [total, mine, stats, people, modules, closedRecently] = await Promise.all([
    prisma.feedbackTicket.count({ where }),
    prisma.feedbackTicket.count({ where: { AND: [scope, inbox(user)] } }),
    prisma.feedbackTicket.groupBy({ by: ["status"], where: scope, _count: true }),
    prisma.feedbackTicket.groupBy({ by: ["authorId", "authorName", "developerId", "developerName"], where: scope }),
    prisma.feedbackTicket.groupBy({ by: ["module"], where: scope, orderBy: { module: "asc" } }),
    prisma.feedbackTicket.findMany({
      where: { ...scope, status: "APPROVED", stateSince: { gte: new Date(now - 30 * 86400000) } },
      select: { createdAt: true, stateSince: true }
    })
  ]);
  const authors = new Map(people.map(t => [t.authorId, t.authorName]));
  const owners = new Map(authors);
  for (const t of people) if (t.developerId && t.developerName) owners.set(t.developerId, t.developerName);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(leerPagina(query.page), totalPages);
  const skip = (page - 1) * pageSize;
  const tickets = await prisma.feedbackTicket.findMany({
    where, ...(board ? {} : { skip, take: pageSize }), orderBy: [{ updatedAt: "desc" }, { number: "desc" }],
    select: {
      id: true, number: true, version: true, title: true, status: true, authorId: true, authorName: true,
      developerId: true, developerName: true, priority: true, category: true, module: true,
      updatedAt: true, createdAt: true, stateSince: true, _count: { select: { comments: true } }
    }
  });
  const average = closedRecently.reduce((sum,t) => sum + (+t.stateSince - +t.createdAt), 0) / (closedRecently.length || 1);
  function card(t: typeof tickets[number]) {
    const closed = t.status === "APPROVED" || t.status === "DISMISSED";
    return <li key={t.id}>
      <div className="feedback-list-main">
        <div className="feedback-meta"><strong>{ticketNumber(t.number)}</strong>
          <span data-priority={t.priority}>{t.priority}</span><span>{t.category} · {t.module}</span>
        </div>
        <Link className="feedback-title" href={feedbackTicketPath(t.id)}>{t.title}</Link>
        <div className="feedback-meta">
          <span>Creado por {t.authorName}</span>
          <span>{t._count.comments} {t._count.comments === 1 ? "comentario" : "comentarios"}</span>
          <time title={formatAuditDate(t.updatedAt)} dateTime={t.stateSince.toISOString()}>
            {closed ? "Finalizado en " + duration(+t.stateSince - +t.createdAt) : duration(now - +t.stateSince) + " en este estado"}
          </time>
        </div>
      </div>
      <div className="feedback-owner">
        {!board && <span className="feedback-status" data-status={t.status}>{feedbackStatusLabels[t.status]}</span>}
        {!closed && <small>{responsible(t)}</small>}
        {reviewer && !closed && !t.developerId && <TicketActionForm action={changeFeedbackStatus.bind(null,t.id,t.version)} intent="assign" label="Asignarme" secondary />}
      </div>
    </li>;
  }
  const title = reviewer ? "Todos los tickets" : "Mis tickets";
  const tabs = [["", title], ["mine", "Mi bandeja (" + mine + ")"], ["created", "Creados por mí"], ["closed", "Finalizados"]];
  function filter(key: string, label: string, options: readonly string[] | Map<string,string>) {
    const entries = options instanceof Map ? [...options] : options.map(v => [v,v]);
    return <select aria-label={label} name={key} defaultValue={params.get(key) ?? ""}>
      <option value="">{label}</option>
      {entries.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>;
  }

  return (
    <AdminShell role={user.role} title="Ayudanos a mejorar!" eyebrow="Tickets de mejora"
      action={<Link className="button" href={feedbackPath + "/nuevo"}>Nuevo ticket</Link>}>
      <nav className="feedback-stats" aria-label="Resumen general">
        {feedbackStatuses.map(s => <Link key={s} aria-current={s === status ? "page" : undefined}
          href={feedbackPath + "?status=" + s + (board ? "&view=board" : "")}>
          <span className="feedback-status" data-status={s}>{feedbackStatusLabels[s]}</span>
          <strong>{stats.find(item => item.status === s)?._count ?? 0}</strong>
        </Link>)}
      </nav>
      {closedRecently.length > 0 && <p className="feedback-summary">
        Últimos 30 días · {closedRecently.length} {closedRecently.length === 1 ? "ticket aprobado" : "tickets aprobados"} · Tiempo promedio hasta el cierre <strong>{duration(average)}</strong>
      </p>}
      <section className="plain-card admin-section feedback-card" aria-label={title}>
        <h2 className="sr-only">{title}</h2>
        <nav className="feedback-tabs" aria-label="Bandejas">
          {tabs.map(([key,label]) => <Link key={key} href={href({tab:key,status:""})} aria-current={tab === key ? "page" : undefined}>{label}</Link>)}
          <Link className="ghost-button" href={href({view:board ? "" : "board"})}>{board ? "Ver lista" : "Ver Kanban"}</Link>
        </nav>
        <form action={feedbackPath} className="feedback-filters admin-form-grid" key={params.toString()}>
          <input type="hidden" name="tab" value={tab} />
          {board && <input type="hidden" name="view" value="board" />}
          <input type="search" aria-label="Buscar tickets" name="q" placeholder="Buscar por número, título o texto" defaultValue={q ?? ""} />
          {filter("status","Estado",new Map(feedbackStatuses.map(s => [s,feedbackStatusLabels[s]])))}
          {filter("priority","Prioridad",priorities)}
          {filter("category","Tipo",categories)}
          {filter("module","Módulo",modules.map(m => m.module))}
          {reviewer && filter("author","Autor",authors)}
          {filter("owner","Responsable",owners)}
          <button className="button">Filtrar</button>
          <Link className="ghost-button" href={feedbackPath}>Limpiar</Link>
        </form>
        {!tickets.length ? <p className="feedback-empty">No hay tickets en esta vista.</p> : board ?
          <div className="feedback-board">
            {feedbackStatuses.filter(s => !status || status === s).map(s => {
              const column = tickets.filter(t => t.status === s);
              return <section key={s}>
                <h3 className="feedback-status" data-status={s}>{feedbackStatusLabels[s]} · {column.length}</h3>
                <ul className="feedback-list">{column.map(card)}</ul>
              </section>;
            })}
          </div> :
          <ul className="feedback-list"><FilasContinuas pagina={page}>{tickets.map(card)}</FilasContinuas></ul>}
      </section>
      {!board && <Paginador page={page} totalPages={totalPages} total={total} desde={total ? skip + 1 : 0}
        hasta={Math.min(skip + pageSize, total)} hrefPagina={number => hrefDePagina(feedbackPath, query, number)} etiqueta="tickets" />}
    </AdminShell>
  );
}

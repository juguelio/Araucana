import { PublicBoard } from "./public-board";
import type { PublicParams } from "./view";

export const metadata = { title: "Servicio público · Listado · La Araucana" };

export default async function ServicioPublicoPage({ searchParams }: { searchParams: Promise<PublicParams> }) {
  return <PublicBoard params={await searchParams} />;
}

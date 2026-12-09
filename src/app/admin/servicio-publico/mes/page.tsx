import { PublicBoard } from "../public-board";
import type { PublicParams } from "../view";

export const metadata = { title: "Servicio público · Mes · La Araucana" };

export default async function ServicioPublicoMesPage({ searchParams }: { searchParams: Promise<PublicParams> }) {
  return <PublicBoard params={await searchParams} monthly />;
}

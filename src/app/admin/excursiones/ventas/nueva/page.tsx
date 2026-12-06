import { redirectToService, type ServiceEntryQuery } from "../../../reservas/nueva/legacy-service-entry";

export default async function NewPage({ searchParams }: { searchParams: Promise<ServiceEntryQuery> }) {
  redirectToService("excursion", await searchParams);
}

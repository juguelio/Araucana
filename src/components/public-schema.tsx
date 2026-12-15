import { agency } from "@/lib/public/seo";

/** Sólo se pasan datos públicos, nunca el registro completo de la base. */
export function PublicSchema({ nodes }: { nodes: object[] }) {
  const graph = { "@context": "https://schema.org", "@graph": [agency, ...nodes] };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, "\\u003c") }} />;
}

import { ClientOnly, createFileRoute } from "@tanstack/react-router";

import { Capsule } from "@/components/capsule/Capsule";
import { FILTERS, type Filter } from "@/components/capsule/EvaluationsPanel";

const TITLE = "Dynamo Light Capsule ☀️ watch the sun live | 0xRay";
const SHARE_TITLE = "Dynamo Light Capsule ☀️ watch the sun live";
const DESCRIPTION =
  "A live stream from the Sun: NOAA GOES X-ray readings and Dynamo evaluations, each leaving the Sun as a soft burst of light, replayed until the next one arrives. A source of truth outside AI, by 0xRay.";
const URL = "https://capsule.0xray.dev/";

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebApplication",
      name: "Dynamo Light Capsule",
      url: URL,
      applicationCategory: "VisualizationApplication",
      operatingSystem: "Any web browser",
      isAccessibleForFree: true,
      description: DESCRIPTION,
      author: { "@type": "Person", name: "Blaze", url: "https://x.com/Blaze0x1" },
      publisher: { "@type": "Organization", name: "0xRay", url: "https://x.com/0xRayAI" },
      license: "https://opensource.org/licenses/MIT",
      codeRepository: "https://github.com/0xRayAI/light-capsule",
    },
    {
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "What is the Dynamo Light Capsule?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "A live solar observatory built by 0xRay. NOAA GOES X-ray readings and Dynamo governance evaluations stream beside the Sun; recent evaluations replay until a new one arrives.",
          },
        },
        {
          "@type": "Question",
          name: "What is Dynamo?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Dynamo is 0xRay's governance oracle. It scores decisions against measured solar states instead of opinion, so AI has a source of truth outside itself.",
          },
        },
        {
          "@type": "Question",
          name: "Where does the data come from?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "X-ray flux and the Kp index come from NOAA SWPC feeds, checked every 60 seconds. Evaluations, verdicts and vortex alignment come from Dynamo's public history.",
          },
        },
        {
          "@type": "Question",
          name: "What do the colors mean?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Orange is long-band X-ray (0.1 to 0.8 nm), blue is short-band X-ray (0.05 to 0.4 nm), and pink is Dynamo's spectral index. Verdict badges are gold for PASS, muted lavender for NEEDS_REVISION and red for REJECT. Each evaluation leaves the Sun as a soft burst in its verdict colour, without full-screen flashes.",
          },
        },
      ],
    },
  ],
};

interface CapsuleSearch {
  demo?: boolean;
  filter?: string;
}

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): CapsuleSearch => {
    const out: CapsuleSearch = {};
    const demo = search["demo"];
    // `?demo` on its own (the original link format) turns the simulation on.
    if (demo !== undefined && demo !== false && demo !== "false") out.demo = true;
    const filter = search["filter"];
    if (typeof filter === "string" && filter) out.filter = filter;
    return out;
  },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { name: "theme-color", content: "#000000" },
      { name: "author", content: "Blaze (@Blaze0x1)" },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "0xRay" },
      { property: "og:title", content: SHARE_TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:url", content: URL },
      { property: "og:image", content: "https://capsule.0xray.dev/og.png" },
      { name: "twitter:image", content: "https://capsule.0xray.dev/og.png" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@0xRayAI" },
      { name: "twitter:creator", content: "@Blaze0x1" },
      { name: "twitter:title", content: SHARE_TITLE },
      { name: "twitter:description", content: DESCRIPTION },
    ],
    links: [{ rel: "canonical", href: URL }],
    scripts: [{ type: "application/ld+json", children: JSON.stringify(JSON_LD) }],
  }),
  component: Index,
});

function isFilter(v: string | undefined): v is Filter {
  return FILTERS.some((f) => f === v);
}

function Index() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const filter: Filter = isFilter(search.filter) ? search.filter : "all";

  return (
    <ClientOnly fallback={<Loading />}>
      <Capsule
        demo={search.demo === true}
        filter={filter}
        onFilter={(f) => {
          const next: CapsuleSearch = {};
          if (search.demo) next.demo = true;
          if (f !== "all") next.filter = f;
          void navigate({ to: ".", search: next, replace: true });
        }}
        onExitDemo={() => {
          const next: CapsuleSearch = {};
          if (search.filter) next.filter = search.filter;
          void navigate({ to: ".", search: next, replace: true });
        }}
      />
    </ClientOnly>
  );
}

function Loading() {
  return (
    <main className="flex h-dvh flex-col items-center justify-center gap-3 bg-background text-foreground">
      <h1 className="font-display text-4xl">Light Capsule</h1>
      <p className="eyebrow">Catching sunlight…</p>
    </main>
  );
}

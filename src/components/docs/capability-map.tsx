import { CAPABILITIES, CAPABILITY_MODE_LABEL, type CapabilityMode } from "@/lib/docs/capabilities";

const MODE_CLASS: Record<CapabilityMode, string> = {
  core: "bg-brand-600 text-white",
  env: "bg-brand-50 text-brand-800 ring-1 ring-brand-200",
  service: "bg-sky-50 text-sky-800 ring-1 ring-sky-200",
  config: "bg-cream-100 text-ink-700 ring-1 ring-cream-300",
  process: "bg-ink-100 text-ink-600 ring-1 ring-ink-200",
};

/** AI, data and integration capabilities with their code paths (src/lib/docs/capabilities.ts). */
export function CapabilityMap() {
  return (
    <section id="capabilities" className="scroll-mt-8 space-y-6 border-t border-brand-900/15 pt-7">
      <div>
        <h2 className="text-2xl font-semibold sm:text-3xl">Capability map</h2>
        <p className="mt-3 text-ink-600">
          Every AI, data and integration capability, where it lives in the source, and how it is switched on. “On with a key” features fall back
          gracefully when their key is missing.
        </p>
      </div>
      {CAPABILITIES.map((group) => (
        <div key={group.id} id={`cap-${group.id}`} className="overflow-hidden rounded-2xl border border-brand-900/10 bg-white">
          <h3 className="bg-cream-50 px-5 py-3 text-lg font-semibold text-brand-950">{group.title}</h3>
          <ul className="divide-y divide-cream-200">
            {group.items.map((item) => (
              <li key={item.name} className="grid gap-2 px-5 py-3 text-sm md:grid-cols-[1fr_2fr]">
                <div>
                  <p className="font-semibold text-brand-950">{item.name}</p>
                  <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${MODE_CLASS[item.mode]}`}>{CAPABILITY_MODE_LABEL[item.mode]}</span>
                </div>
                <div className="min-w-0">
                  <p className="text-ink-700">{item.how}</p>
                  <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 font-mono text-xs break-all text-ink-500">
                    {item.code.map((path) => (
                      <code key={path}>{path}</code>
                    ))}
                  </p>
                  {item.enable && <p className="mt-1 text-xs text-ink-500">Enable: {item.enable}</p>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

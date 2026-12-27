import { PluginMarketplaceSkeleton } from "@foundry/ui/plugin-marketplace";
import { PLUGIN_METAS } from "@/lib/plugins";

export default function Loading() {
  return (
    <div aria-busy="true" className="contents">
      <PluginMarketplaceSkeleton cards={PLUGIN_METAS.length} />
    </div>
  );
}

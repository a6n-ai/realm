import { PageLoading } from "@foundry/navigation/page-loading";

// Tab body while it loads; the header, stats and tab bar come from the layout.
export default function CustomerTabLoading() {
  return <PageLoading layout="detail" />;
}

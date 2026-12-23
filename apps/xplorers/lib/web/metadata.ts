type Image = { url: string; width?: number; height?: number; alt?: string };

// Only the fields the pages set (lib/landing/meta.ts).
export type Metadata = {
  title?: string;
  description?: string;
  alternates?: { canonical?: string };
  openGraph?: { title?: string; description?: string; url?: string; siteName?: string; type?: string; locale?: string; images?: Image[] };
  twitter?: { card?: string; title?: string; description?: string; images?: string[] };
};

export type Sitemap = { url: string; changeFrequency?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never"; priority?: number }[];

export function SkripJsonLd({ data }: { data: Record<string, unknown> }) {
  const isi = JSON.stringify(data).replace(/</g, "\\u003c");
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: isi }}
    />
  );
}

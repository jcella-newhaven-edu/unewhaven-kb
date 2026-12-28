import ArticleList from "@/app/article-list";
import type { RelatedGuide } from "@/lib/data/articles";
import { endCardHeading } from "./end-card-styles";

/**
 * "Related guides" after an article's body: the guides from getRelatedGuides, as the site's usual
 * divided list, with each title a level-3 heading under this level-2 one. Nothing at all when
 * there are none, so the page never shows an empty heading.
 */
export default function RelatedGuides({ guides, className = "" }: { guides: RelatedGuide[]; className?: string }) {
  if (!guides.length) return null;
  return (
    <section aria-labelledby="related-guides-heading" className={className}>
      <h2 id="related-guides-heading" className={endCardHeading}>Related guides</h2>
      <ArticleList articles={guides} heading="h3" className="mt-3" />
    </section>
  );
}

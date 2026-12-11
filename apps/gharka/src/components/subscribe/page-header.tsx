import wordmark from "../../assets/icons/wordmark.svg";
import { PAGE } from "../home/parts";

/** The app host has no public layout: the wordmark is a plain link back to the site. */
export function PageHeader({ publicUrl }: { publicUrl: string }) {
  return (
    <header className={`${PAGE} flex items-center py-4`}>
      <a href={publicUrl} className="inline-flex min-h-11 items-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring">
        <img src={wordmark} alt="Ghar Ka" width={150} height={44} />
      </a>
    </header>
  );
}

import { Markdown } from "@/components/chat/Markdown";

export const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path);

/** A Markdown file open to be read: formatted, in the reading font. Editing shows the text as it is written. */
export const Reading = ({ content }: { content: string }) => (
  <div className="h-full overflow-y-auto thin-scroll px-5 pt-7 pb-16" data-testid="file-reading">
    <div className="reading">
      {content.trim() ? <Markdown>{content.replace(/^---\n[\s\S]*?\n---\n/, "")}</Markdown> : <p className="text-sm text-fg-subtle">Este arquivo ainda está vazio.</p>}
    </div>
  </div>
);

import { Markdown } from "@/components/chat/Markdown";

export const isMarkdown = (path: string) => /\.(md|markdown)$/i.test(path);
/** Text made for people, not code: shown in the app's font, never the terminal's. */
export const isProse = (path: string) => isMarkdown(path) || /\.(txt|text|rtf|srt|vtt|pdf)$/i.test(path) || /(^|\/)(readme|license|licença|changelog|notas?)$/i.test(path);

/** A text as it was written, line by line, in the app's font. */
export const PlainText = ({ content, testId }: { content: string; testId?: string }) => <div className="plain-text" data-testid={testId}>{content}</div>;

/** A Markdown file open to be read: formatted, in the reading font. Editing shows the text as it is written. */
export const Reading = ({ content, path }: { content: string; path?: string }) => (
  <div className="h-full overflow-y-auto thin-scroll px-5 pt-7 pb-16" data-testid="file-reading">
    <div className="reading">
      {content.trim() && path && !isMarkdown(path) ? <PlainText content={content} /> : content.trim() ? <Markdown>{content.replace(/^---\n[\s\S]*?\n---\n/, "")}</Markdown> : <p className="text-sm text-fg-subtle">Este arquivo ainda está vazio.</p>}
    </div>
  </div>
);

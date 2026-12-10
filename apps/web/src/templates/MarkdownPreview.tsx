import Markdown, { type Components } from "react-markdown";

const previewLimit = 100_000;
const components: Components = {
  a: ({ href, children }) => href ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <>{children}</>,
};

export default function MarkdownPreview({ markdown }: { markdown: string }) {
  return (
    <div className="text-sm leading-relaxed wrap-anywhere [&_a]:text-blue-700 [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_code]:font-mono [&_code]:text-[0.9em] [&_h1]:text-2xl [&_h2]:text-xl [&_h3]:text-lg [&_ol]:list-decimal [&_ol]:pl-6 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-3 [&_ul]:list-disc [&_ul]:pl-6 [&_li]:my-1 [&_hr]:border-border [&>:is(h1,h2,h3,h4,h5,h6)]:font-semibold [&>*+*]:mt-3 dark:[&_a]:text-blue-300">
      {markdown.length > previewLimit && <p className="text-muted-foreground">Showing the first 100,000 characters. Open the editor to see the full source.</p>}
      <Markdown skipHtml disallowedElements={["img"]} components={components}>
        {markdown.slice(0, previewLimit)}
      </Markdown>
    </div>
  );
}

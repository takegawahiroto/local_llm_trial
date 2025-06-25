import { useEffect, useRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeRaw from "rehype-raw";
import remarkGfm from "remark-gfm";

export const MarkdownViewer = ({
  content,
  scrollToAnchor,
  className,
  components,
}: {
  content: string;
  scrollToAnchor?: string | null;
  className?: string;
  components?: Components;
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollToAnchor && containerRef.current) {
      const element = containerRef.current.querySelector(`a[name="${scrollToAnchor}"]`);
      console.log("scroll to anchor", scrollToAnchor, element);
      if (element) {
        element.scrollIntoView({ behavior: "smooth" });
      }
    }
  }, [scrollToAnchor]);

  const baseClasses = "prose overflow-y-auto h-full w-full max-w-full rounded-lg";

  return (
    <div ref={containerRef} className={`${baseClasses} ${className}`.trim()}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw]}
        skipHtml={false}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

import { Info } from "lucide-react";
import type React from "react";
import { MarkdownViewer } from "@/components/DocumentViewer";
import { Button } from "@/components/ui/button";
import type { ReleaseNote } from "@/utils/markdownParser";

interface Props {
  latestRelease: ReleaseNote;
  onClick: () => void;
}

const ReleaseInfoSummary: React.FC<Props> = ({ latestRelease, onClick }) => {
  const { date, title, description } = latestRelease;
  return (
    <div className="border rounded-lg p-2 mt-3 bg-gray-50">
      <div className="flex justify-between items-center">
        <div>
          <h4 className="font-semibold my-1 text-base">
            {date} {title}
          </h4>
        </div>
        <Button variant="ghost" onClick={onClick} className="px-0 flex items-center text-blue-600">
          <Info className="w-5 h-5 mr-1" />
          履歴を見る
        </Button>
      </div>
      <MarkdownViewer
        content={description}
        components={{
          strong: ({ node, ...props }) => <strong className="text-base" {...props} />,
          p: ({ node, ...props }) => <p className="my-2 text-sm" {...props} />,
          ul: ({ node, ...props }) => <ul className="my-3" {...props} />,
          li: ({ node, ...props }) => <li className="text-sm" {...props} />,
        }}
      />
    </div>
  );
};

export default ReleaseInfoSummary;

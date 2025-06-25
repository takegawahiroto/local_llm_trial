import type React from "react";
import { useState } from "react";
import ReactMarkdown from "react-markdown";
import releaseNotesText from "@/release-notes.md?raw";

import { parseReleaseNotes } from "@/utils/markdownParser";
import ReleaseInfoDialog from "./ReleaseInfoDialog.js";
import ReleaseInfoSummary from "./ReleaseInfoSummary.js";

const INSTRUCTION_CONTENT = `
# 【ノウハウ伝承ヒアリングアプリご利用の手引き】

このアプリは、あなたの豊富な知識/経験を若手に伝えるためのものです。

- 画面左側に関連資料が表示されます。資料を参照しつつ、記載されていない重要な内容を教えてください。
- マイクアイコンで音声入力が可能です。専門用語は、必要に応じてテキスト入力で修正をお願いいたします。

みなさまの貴重な知識/経験を引き継ぐお手伝いをさせていただきます。よろしくお願いいたします。
`;

const UsageInstruction: React.FC = () => {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const releases = parseReleaseNotes(releaseNotesText);

  return (
    <div className="max-w-none w-full p-5 bg-white bg-opacity-90 rounded-lg shadow-md prose prose-sm">
      <ReactMarkdown
        components={{
          h1: ({ node, ...props }) => <h1 className="text-center mb-4 text-2xl" {...props} />,
          p: ({ node, ...props }) => <p className="my-2" {...props} />,
          ul: ({ node, ...props }) => <ul className="my-3" {...props} />,
        }}
      >
        {INSTRUCTION_CONTENT}
      </ReactMarkdown>
      <ReleaseInfoSummary latestRelease={releases[0]} onClick={() => setIsDialogOpen(true)} />
      <ReleaseInfoDialog
        isOpen={isDialogOpen}
        onClose={() => setIsDialogOpen(false)}
        releases={releases}
      />
    </div>
  );
};

export default UsageInstruction;

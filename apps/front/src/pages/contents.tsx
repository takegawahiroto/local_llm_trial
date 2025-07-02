import { Loader } from "lucide-react";
import { useRef, useState } from "react";
import { useLocation, useNavigate } from "@/atoms";
import { MarkdownViewer } from "@/components/DocumentViewer";
import { Button } from "@/components/ui/button";
import { useChatStartPage } from "@/pages/-contents/hooks/useChatStartPage";
import { useDocumentContent } from "@/pages/-contents/hooks/useDocumentContent";

export default function DocumentSelectPage() {
  const route = useLocation();
  const navigate = useNavigate();
  if (route.path !== "/contents") {
    navigate({ path: "/" });
    return null;
  }
  const { docId, isCommon } = route;

  const sectionRefs = useRef<Record<number, HTMLElement | null>>({});
  const [selectedPage, setSelectedPage] = useState<number | null>(null);

  const { doc, error: docError } = useDocumentContent(docId, isCommon);
  const { selectPage, error: selectError, isLoading } = useChatStartPage(docId);

  const handlePageClick = (page: number) => {
    sectionRefs.current[page]?.scrollIntoView({ behavior: "smooth" });
  };

  const togglePageSelection = (page: number) => {
    setSelectedPage((prev) => (prev === page ? null : page));
  };

  const handleConfirm = () => {
    if (selectedPage !== null) {
      selectPage(selectedPage);
    }
  };

  return (
    <div className="relative flex h-screen">
      <div className="w-40 border-r h-screen p-4 fixed left-0 top-0 overflow-y-auto bg-gray-50">
        <h2 className="text-lg font-bold mb-4">ページ一覧</h2>
        {doc?.pages.map((page) => (
          <button
            key={page.pageNumber}
            type="button"
            onClick={() => handlePageClick(page.pageNumber)}
            className="w-full text-left p-2 rounded mb-2 hover:bg-gray-100"
          >
            P. {page.pageNumber}
          </button>
        ))}
      </div>

      <main className="ml-40 flex-1 p-2 overflow-y-auto h-screen pb-32">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-semibold mt-5">{doc?.title}</h1>
        </div>
        {docError && (
          <div className="text-center text-red-500 font-medium mt-10">
            エラーが発生しました。前の画面に戻るか、ページの再読み込みをして、再度お試しください。
          </div>
        )}
        {doc?.pages.map((page) => (
          <section
            key={page.pageNumber}
            ref={(el) => {
              sectionRefs.current[page.pageNumber] = el;
            }}
            className="mb-5 p-3"
          >
            <label className="flex gap-2 cursor-pointer mb-4">
              <input
                type="checkbox"
                checked={selectedPage === page.pageNumber}
                onChange={() => togglePageSelection(page.pageNumber)}
                className="cursor-pointer"
              />
              <h2 className="text-lg font-medium">P. {page.pageNumber}</h2>
            </label>
            <div className="grid grid-cols-10 gap-1">
              <div className="col-span-4 h-96 border rounded flex items-center justify-center">
                <img
                  src={page.pagePreview}
                  alt={`ページ ${page.pageNumber} の画像`}
                  className="h-96 p-1"
                />
              </div>
              <div className="col-span-6 flex items-center justify-center">
                <MarkdownViewer content={page.contentMarkdown ?? ""} className="pl-3 bg-white" />
              </div>
            </div>
          </section>
        ))}

        <div className="fixed bottom-0 left-40 right-0 bg-white border-t p-4 flex justify-between items-center">
          <div
            className={`pl-3 text-lg font-medium transition-colors ${selectedPage !== null ? "text-gray-800" : "text-gray-400"}`}
          >
            {selectedPage !== null
              ? `P. ${selectedPage} から対話を開始する`
              : "対話を始めるページをクリックして選択してください"}
          </div>
          <Button
            variant="primary"
            disabled={selectedPage === null || isLoading}
            onClick={handleConfirm}
            className="mr-3 px-6 py-2 transition-transform"
          >
            {isLoading ? (
              <>
                <Loader className="animate-spin h-5 w-5 mr-2" />
                決定
              </>
            ) : (
              "決定"
            )}
          </Button>
        </div>
      </main>
    </div>
  );
}

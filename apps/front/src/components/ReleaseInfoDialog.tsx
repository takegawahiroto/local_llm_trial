import { MarkdownViewer } from "@/components/DocumentViewer";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ReleaseNote } from "@/utils/markdownParser";

interface ReleaseInfoProps {
  isOpen: boolean;
  onClose: () => void;
  releases: ReleaseNote[];
}

const ReleaseInfoDialog: React.FC<ReleaseInfoProps> = ({ isOpen, onClose, releases }) => {
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[80vw] sm:max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="mt-4">リリース情報</DialogTitle>
        </DialogHeader>
        <div className="mb-2 px-2">
          {releases.map((release, idx) => (
            <div key={idx} className="border rounded-md bg-gray-100 p-3 my-4">
              <h3 className="text-lg font-semibold mb-2">
                {release.date}　{release.title}
              </h3>
              <MarkdownViewer content={release.description} />
            </div>
          ))}
        </div>
        <div className="text-right px-3">
          <Button variant="primary" onClick={onClose}>
            閉じる
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ReleaseInfoDialog;

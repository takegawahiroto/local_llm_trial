import { UserPen } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import UserForm from "./UserForm.js";

interface UserEditDialogProps {
  userInfo: { department: string; name: string } | undefined;
  onSave: (department: string, name: string) => void;
}

const UserEditDialog = ({ userInfo, onSave }: UserEditDialogProps) => {
  const [isOpen, setIsOpen] = useState(false);

  const handleSave = (department: string, name: string) => {
    if (userInfo) {
      onSave(department, name);
      setIsOpen(false);
    }
  };

  const handleCancel = () => {
    setIsOpen(false);
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-2 hover:scale-[1.02]">
          <UserPen className="h-4 w-4" />
          {userInfo?.name}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[50vw] sm:max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>ユーザー編集</DialogTitle>
        </DialogHeader>
        <UserForm
          userInfo={userInfo}
          onSave={handleSave}
          buttonText="保存"
          mode="edit"
          onCancel={handleCancel}
        />
      </DialogContent>
    </Dialog>
  );
};

export default UserEditDialog;

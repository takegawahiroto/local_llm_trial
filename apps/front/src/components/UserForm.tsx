import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface UserFormProps {
  userInfo: { id: string; department: string; name: string } | null;
  onSave: (department: string, name: string) => void;
  buttonText: string;
  mode: "register" | "edit";
  onCancel?: () => void;
}

const MAX_LENGTH = 50;

const UserForm = ({ userInfo, onSave, buttonText, mode, onCancel }: UserFormProps) => {
  const [department, setDepartment] = useState<string>("");
  const [name, setName] = useState<string>("");

  const isDepartmentValid = department.length <= MAX_LENGTH;
  const isNameValid = name.length <= MAX_LENGTH;

  useEffect(() => {
    if (userInfo) {
      setDepartment(userInfo.department);
      setName(userInfo.name);
    }
  }, [userInfo]);

  const handleSubmit = () => {
    if (department.trim() && name.trim()) {
      onSave(department.trim(), name.trim());
    }
  };

  return (
    <div className={mode === "register" ? "space-y-3 w-96 mx-auto" : "space-y-4"}>
      <label htmlFor="department" className="block text-sm font-medium text-gray-700">
        所属
      </label>
      <Input
        id="department"
        type="text"
        value={department}
        onChange={(e) => setDepartment(e.target.value)}
        className="mt-1 px-4 duration-300 ease-in-out"
        placeholder="所属先を入力してください"
      />
      {!isDepartmentValid && (
        <span className="text-red-500 text-xs ml-2">※50文字以内で入力してください</span>
      )}
      <label htmlFor="name" className="block text-sm font-medium text-gray-700">
        名前
      </label>
      <Input
        id="name"
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="mt-1 px-4 duration-300 ease-in-out"
        placeholder="名前を入力してください"
      />
      {!isNameValid && (
        <span className="text-red-500 text-xs ml-2">※50文字以内で入力してください</span>
      )}
      <div
        className={`flex ${mode === "register" ? "justify-center mt-5 pt-3" : "justify-end mt-4"}`}
      >
        {mode === "edit" && onCancel && (
          <Button variant="outline" className="mr-2" onClick={onCancel}>
            キャンセル
          </Button>
        )}
        <Button
          variant="primary"
          onClick={handleSubmit}
          disabled={!department.trim() || !name.trim() || !isDepartmentValid || !isNameValid}
        >
          {buttonText}
        </Button>
      </div>
    </div>
  );
};

export default UserForm;

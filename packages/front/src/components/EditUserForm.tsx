import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { User, UserInput } from "../api-client.js";

interface FormData {
  name?: string;
  department?: string;
  generateIcon?: boolean;
}

export interface EditUserFormProps {
  user: User | null;
  onUserUpdate: (user: UserInput) => void;
}

export function EditUserForm({ user, onUserUpdate }: EditUserFormProps) {
  const [overrides, setOverrides] = useState<FormData>({
    name: user?.name,
    department: user?.department,
    generateIcon: false,
  });

  const formData = {
    name: overrides.name || user?.name || "",
    department: overrides.department || user?.department || "",
    generateIcon: overrides.generateIcon || false,
  };

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !formData.department) {
      setError("名前と部署は必須です");
      return;
    }

    try {
      setSaving(true);
      setError(null);

      onUserUpdate({
        name: formData.name,
        department: formData.department,
        generateIcon: formData.generateIcon,
      });

      navigate({ to: "/" });
    } catch (_err) {
      setError("保存に失敗しました");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    navigate({ to: "/" });
  };

  return (
    <div className="bg-white shadow-sm rounded-lg p-6">
      <form onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-md p-4">
            <div className="flex">
              <div className="ml-3">
                <h3 className="text-sm font-medium text-red-800">エラー</h3>
                <div className="mt-2 text-sm text-red-700">{error}</div>
              </div>
            </div>
          </div>
        )}

        <div>
          <label htmlFor="name" className="block text-sm font-medium text-gray-700 mb-2">
            名前 <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            id="name"
            value={formData.name}
            onChange={(e) => setOverrides((prev) => ({ ...prev, name: e.target.value }))}
            className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            required
          />
        </div>

        <div>
          <label htmlFor="department" className="block text-sm font-medium text-gray-700 mb-2">
            部署 <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            id="department"
            value={formData.department}
            onChange={(e) => setOverrides((prev) => ({ ...prev, department: e.target.value }))}
            className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            required
          />
        </div>

        <div>
          <label className="flex items-center space-x-2">
            <input
              type="checkbox"
              checked={formData.generateIcon}
              onChange={(e) =>
                setOverrides((prev) => ({ ...prev, generateIcon: e.target.checked }))
              }
              className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
            />
            <span className="text-sm text-gray-700">新しいアイコンを生成する</span>
          </label>
        </div>

        <div className="flex justify-end space-x-3 pt-4">
          <button
            type="button"
            onClick={handleCancel}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 border border-gray-300 rounded-md hover:bg-gray-200 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-gray-500"
          >
            キャンセル
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 border border-transparent rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? "保存中..." : "保存"}
          </button>
        </div>
      </form>
    </div>
  );
}

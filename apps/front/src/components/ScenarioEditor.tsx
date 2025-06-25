import type React from "react";
import { useEffect, useRef, useState } from "react";
import { useInitialScenario, useScenarioEdit } from "@/atoms";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const ScenarioEditor = () => {
  const initialScenario = useInitialScenario();
  const [scenario, setScenario] = useScenarioEdit();
  const [isOpen, setIsOpen] = useState(false);
  const [editedScenario, setEditedScenario] = useState<typeof initialScenario>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setEditedScenario(scenario);
  }, [scenario]);

  const handleOpen = () => setIsOpen(true);
  const handleClose = () => setIsOpen(false);

  const handleSave = () => {
    setScenario(editedScenario);
    handleClose();
  };

  const handleReset = () => {
    setEditedScenario(initialScenario);
  };

  const handleChange = (index: number, field: string, value: string) => {
    const newScenario = [...editedScenario];
    newScenario[index] = { ...newScenario[index], [field]: value };
    setEditedScenario(newScenario);
  };

  const handleAddRow = () => {
    setEditedScenario([...editedScenario, { role: "user", content: "", displayOnlyText: "" }]);
  };

  const handleRemoveRow = (index: number) => {
    const newScenario = [...editedScenario];
    newScenario.splice(index, 1);
    setEditedScenario(newScenario);
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const uploadedScenario = JSON.parse(e.target?.result as string);
          setEditedScenario(uploadedScenario);
        } catch (error) {
          console.error("Error parsing JSON file:", error);
          alert("Invalid JSON file. Please upload a valid scenario file.");
        }
      };
      reader.readAsText(file);
    }
  };

  const handleDownload = () => {
    const dataStr = JSON.stringify(editedScenario, null, 2);
    const dataUri = `data:application/json;charset=utf-8,${encodeURIComponent(dataStr)}`;
    const exportFileDefaultName = "scenario.json";

    const linkElement = document.createElement("a");
    linkElement.setAttribute("href", dataUri);
    linkElement.setAttribute("download", exportFileDefaultName);
    linkElement.click();
  };

  return (
    <>
      <Button onClick={handleOpen}>Edit Scenario</Button>
      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent className="max-w-4xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Scenario</DialogTitle>
          </DialogHeader>
          <div className="flex justify-between mb-4">
            <Button onClick={() => fileInputRef.current?.click()}>Upload Scenario</Button>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileUpload}
              accept=".json"
              style={{ display: "none" }}
            />
            <Button onClick={handleDownload}>Download Scenario</Button>
          </div>
          {editedScenario.map((item, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: <explanation>
            <div key={index} className="mb-4 p-4 border rounded">
              <div className="flex items-center mb-2">
                <Select
                  value={item.role}
                  onValueChange={(value) => handleChange(index, "role", value)}
                >
                  <SelectTrigger className="w-[180px]">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="user">User</SelectItem>
                    <SelectItem value="assistant">Assistant</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="destructive"
                  size="sm"
                  className="ml-auto"
                  onClick={() => handleRemoveRow(index)}
                >
                  Remove
                </Button>
              </div>
              <Textarea
                placeholder="Content"
                value={item.content}
                onChange={(e) => handleChange(index, "content", e.target.value)}
                className="mb-2"
              />
              {item.role === "assistant" && (
                <Textarea
                  placeholder="Display Only Text"
                  value={item.displayOnlyText || ""}
                  onChange={(e) => handleChange(index, "displayOnlyText", e.target.value)}
                />
              )}
            </div>
          ))}
          <Button onClick={handleAddRow}>Add Row</Button>
          <DialogFooter>
            <Button variant="outline" onClick={handleReset}>
              Reset to Default
            </Button>
            <Button onClick={handleSave}>Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ScenarioEditor;

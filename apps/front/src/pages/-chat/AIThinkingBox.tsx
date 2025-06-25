export function AIThinkingBox({ text = "AIが考えています..." }: { text: string }) {
  return (
    <div className="flex justify-start">
      <div className="bg-white px-4 py-2 rounded-lg shadow-lg flex items-center space-x-2">
        <div className="flex space-x-1">
          <div
            className="w-2 h-2 bg-blue-500 rounded-full animate-bounce"
            style={{ animationDelay: "0s" }}
          />
          <div
            className="w-2 h-2 bg-blue-500 rounded-full animate-bounce"
            style={{ animationDelay: "0.2s" }}
          />
          <div
            className="w-2 h-2 bg-blue-500 rounded-full animate-bounce"
            style={{ animationDelay: "0.4s" }}
          />
        </div>
        <span className="text-blue-500">{text}</span>
      </div>
    </div>
  );
}

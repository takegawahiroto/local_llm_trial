import {
  ChevronDown,
  ChevronUp,
  CircleAlert,
  File,
  Loader2,
  Maximize2,
  MessageCircle,
  RotateCw,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import { useKnowhows } from "@/pages/-dashboard/hooks/useKnowhow";
import { type DashboardData, dashboardData, type Knowledge } from "./-dashboard/dashboard-data.js";

type StatType = "updated" | "manual" | "dialog";
type KnowledgeStats = Record<StatType, number>;
const statConfig = {
  manual: {
    icon: File,
    label: "資料から抽出したノウハウ",
    borderColor: "border-blue-200",
    iconColor: "text-blue-600",
    bgColor: "bg-blue-50",
  },
  updated: {
    icon: RotateCw,
    label: "資料＋熟練者のノウハウ",
    borderColor: "border-amber-200",
    iconColor: "text-amber-600",
    bgColor: "bg-amber-50",
  },
  dialog: {
    icon: MessageCircle,
    label: "熟練者から得られた新規ノウハウ",
    borderColor: "border-green-200",
    iconColor: "text-green-600",
    bgColor: "bg-green-50",
  },
} as const;

const docNameToId: { [name: string]: string } = {
  エンジンマウントの設計_202503: "3",
  寒冷地特有の環境ストレスに関する技術参考資料_202503: "4",
  金着前ねじ締結監査_Frサスメン_202503: "5",
  ペダルレイアウトガイドライン_202503: "6",
  凍結・着氷による不具合無き事_202503: "7",
};

type DocumentSource = "local" | "s3";
type MergedDocuments = Record<
  string,
  DashboardData["documents"][string] & { source: DocumentSource }
>;

function useMergedKnowhows(): {
  documents: MergedDocuments;
  isLoading: boolean;
  error: string;
} {
  const { documents: apiDocs, isLoading, error } = useKnowhows();

  const merged = useMemo(() => {
    const apiMap = Object.fromEntries(
      Object.entries(apiDocs).map(([name, data]) => [name, { ...data, source: "s3" as const }]),
    );
    const localMap = Object.fromEntries(
      Object.entries(dashboardData.documents).map(([name, data]) => [
        name,
        { ...data, source: "local" as const },
      ]),
    );
    return { ...apiMap, ...localMap };
  }, [apiDocs]);

  return { documents: merged, isLoading, error };
}

function KnowledgeDashboard() {
  const { documents, isLoading, error } = useMergedKnowhows();
  const documentRefs = useRef<Record<string, HTMLElement | null>>({});
  const [inputQuery, setInputQuery] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandAll, setExpandAll] = useState<boolean | null>(null);

  const handleDocumentClick = (docName: string) => {
    documentRefs.current[docName]?.scrollIntoView({ behavior: "smooth" });
  };

  const toggleExpandAll = () => {
    setExpandAll((prev) => !prev);
  };

  const knowledgeMatches = (k: Knowledge, query: string): boolean => {
    if (!query) return true;
    const lowerQuery = query.toLowerCase();
    const fields = [
      k.attributes.action,
      k.attributes.conditions.details,
      k.attributes.rationale.details,
      k.attributes.tips,
    ];
    return fields.some((field) => field?.toLowerCase().includes(lowerQuery));
  };

  const filteredDocuments = useMemo(() => {
    return Object.entries(documents).reduce(
      (acc, [docName, docData]) => {
        const filteredPages = Object.entries(docData.pages).reduce(
          (pagesAcc, [pageName, pageData]) => {
            const filteredKnowledge = pageData.knowledge.filter((k) =>
              knowledgeMatches(k, searchQuery),
            );
            if (filteredKnowledge.length > 0) {
              pagesAcc[pageName] = { ...pageData, knowledge: filteredKnowledge };
            }
            return pagesAcc;
          },
          {} as { [page: string]: { knowledge: Knowledge[]; image?: string } },
        );
        if (Object.keys(filteredPages).length > 0) {
          acc[docName] = {
            pages: filteredPages,
            source: docData.source,
          };
        }
        return acc;
      },
      {} as typeof documents,
    );
  }, [documents, searchQuery, knowledgeMatches]);

  const base64UrlEncode = (input: string): string => {
    const bytes = new TextEncoder().encode(input);
    const binary = Array.from(bytes)
      .map((b) => String.fromCharCode(b))
      .join("");
    const base64 = btoa(binary);
    return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };

  if (isLoading || error) {
    return (
      <div className="flex justify-center items-center h-screen w-full">
        <div className="text-center space-y-4">
          {isLoading ? (
            <Loader2 className="animate-spin h-10 w-10 mb-4 text-muted-foreground" />
          ) : (
            <>
              <CircleAlert className="h-10 w-10 mb-4 text-red-500" />
              <p className="text-base text-red-500">
                ノウハウの取得に失敗しました。前の画面に戻るか、ページの再読み込みをして、再度お試しください。
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex">
      <div className="w-64 border-r h-screen p-4 fixed left-0 top-0 overflow-y-auto bg-gray-50">
        <div className="mb-4">
          <div className="flex">
            <Input
              type="text"
              placeholder="検索ワードを入力"
              value={inputQuery}
              onChange={(e) => setInputQuery(e.target.value)}
              className="w-full focus-visible:outline-none focus-visible:ring-0"
            />
            <Button
              onClick={() => setSearchQuery(inputQuery)}
              className="rounded-l-none"
              type="button"
            >
              検索
            </Button>
          </div>
        </div>
        <h2 className="text-lg font-bold mb-4">資料一覧</h2>
        {Object.entries(filteredDocuments).map(([docName, _doc]) => (
          <button
            key={docName}
            type="button"
            onClick={() => handleDocumentClick(docName)}
            className="w-full text-left p-2 rounded mb-2 hover:bg-gray-100"
          >
            <div className="font-medium">{docName}</div>
          </button>
        ))}
      </div>
      <div className="ml-64 p-6 w-full">
        <div className="fixed justify-end mb-4 top-4 right-4 opacity-50 hover:opacity-100">
          <Button
            variant="outline"
            onClick={toggleExpandAll}
            className="flex items-center gap-1 w-40"
          >
            {expandAll ? (
              <>
                <ChevronUp className="h-4 w-4" />
                すべて閉じる
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" />
                すべて開く
              </>
            )}
          </Button>
        </div>
        <div className="mx-auto">
          {Object.keys(filteredDocuments).length === 0 && (
            <div className="flex min-h-screen items-center justify-center">
              <div className="text-center text-gray-500 text-lg">
                「{searchQuery}」に該当するノウハウは見つかりませんでした。
              </div>
            </div>
          )}
          {Object.entries(filteredDocuments).map(([docName, docData]) => {
            const allKnowledge = Object.values(docData.pages).flatMap((page) => page.knowledge);
            const docStats = calculateStats(allKnowledge);
            const isLocal = docData.source === "local";
            return (
              <Card
                key={docName}
                className="p-6 mb-8 shadow-md"
                ref={(el) => {
                  documentRefs.current[docName] = el;
                }}
              >
                <h2 className="text-xl font-bold mb-4">{docName}</h2>
                <StatCards stats={docStats} />
                {Object.entries(docData.pages).map(([pageName, pageData]) => (
                  <div key={pageName}>
                    <h3 className="text-xl font-medium mt-8 mb-4">{pageName}</h3>
                    <div className="grid grid-cols-2 gap-6">
                      {pageData.image ? (
                        <div className="relative group">
                          {(() => {
                            const imageUrl = isLocal
                              ? `/api/knowhows/${docNameToId[docName]}/images${pageData.image}`
                              : `/api/knowhows/image/${base64UrlEncode(pageData.image!)}`;

                            return (
                              <>
                                <img
                                  src={imageUrl}
                                  alt={`${pageName}の参照画像`}
                                  className="border-gray-800 border"
                                />
                                <button
                                  onClick={() => window.open(imageUrl, "_blank")}
                                  type="button"
                                  className="absolute top-2 right-2 bg-white bg-opacity-70 p-1 rounded-md shadow-md opacity-0 group-hover:opacity-100 transition-opacity duration-200"
                                  title="画像を拡大表示"
                                >
                                  <Maximize2 className="h-5 w-5" />
                                </button>
                              </>
                            );
                          })()}
                        </div>
                      ) : (
                        <div>表示するページが有りません</div>
                      )}
                      <div>
                        {pageData.knowledge.map((k, i) => (
                          <KnowledgeCard
                            key={i}
                            knowledge={k}
                            expandAll={expandAll}
                            searchQuery={searchQuery}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                ))}
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const calculateStats = (knowledge: Knowledge[]): KnowledgeStats => {
  return knowledge.reduce((acc, k) => {
    const type = k.type === "type1" ? (k.update ? "updated" : "manual") : "dialog";
    acc[type] = (acc[type] || 0) + 1;
    return acc;
  }, {} as KnowledgeStats);
};

function StatCards({ stats }: { stats: KnowledgeStats }) {
  return (
    <div className="grid grid-cols-3 gap-4 mb-6">
      {Object.entries(statConfig).map(([type, config]) => {
        const Icon = config.icon;
        const typ = type as StatType;
        return (
          <Card key={type} className={`${config.borderColor} shadow-sm`}>
            <div className="p-4 flex items-center gap-3">
              <div className={`p-2 rounded-full ${config.bgColor}`}>
                <Icon className={`w-6 h-6 ${config.iconColor}`} />
              </div>
              <div>
                <div className="text-lg font-bold">{stats[typ] || 0}</div>
                <div className="text-sm font-medium">{config.label}</div>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function DialogHistoryPopup({ knowledge }: { knowledge: Knowledge }) {
  const history = knowledge.update?.dialogHistory;
  if (!history) return null;

  const source = knowledge.update?.updatedBy;
  if (!source) return null;

  let name = source.replace(/([^\s]*)\s*(.*)|(.*)/, "$1");
  if (!name.endsWith("さん")) {
    name = `${name}さん`;
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <div className="text-sm text-blue-600 hover:text-blue-800 cursor-pointer flex items-center gap-1 mt-2">
          <MessageCircle className="h-4 w-4" />
          対話の記録を表示
        </div>
      </PopoverTrigger>
      <PopoverContent className="w-[750px] max-h-[80vh] overflow-y-auto bg-gray-50 p-4 shadow-lg">
        <div className="font-bold text-lg text-gray-800 mb-3 border-b pb-2">対話の記録</div>
        {source && <div className="text-md text-gray-700 mb-4 font-medium">{`熟練者 ${name}`}</div>}
        <div className="space-y-4">
          {history?.map((dialog, index) => (
            <div key={index} className="flex justify-start">
              {dialog.role === "AI" ? (
                <div className="max-w-[88%] px-4 py-2 rounded-lg shadow-lg bg-white">
                  <div className="font-medium mb-1 text-gray-700">AI</div>
                  <div className="text-gray-800 whitespace-pre-wrap">{dialog.content}</div>
                </div>
              ) : (
                <div className="flex justify-end w-full">
                  <div className="max-w-[88%] px-4 py-2 rounded-lg shadow-lg bg-blue-500 text-white">
                    <div className="font-medium mb-1">{name}</div>
                    <div className="whitespace-pre-wrap">{dialog.content}</div>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function highlightMatch(text: string, query: string) {
  if (!query) return text;
  const parts = text.split(new RegExp(`(${query})`, "gi"));
  return parts.map((part, i) =>
    part.toLowerCase() === query.toLowerCase() ? <mark key={i}>{part}</mark> : part,
  );
}

function KnowledgeCard({
  knowledge,
  expandAll,
  searchQuery,
}: {
  knowledge: Knowledge;
  expandAll: boolean | null;
  searchQuery: string;
}) {
  const type = knowledge.type === "type1" ? (knowledge.update ? "updated" : "manual") : "dialog";
  const { icon: Icon, iconColor, borderColor, bgColor, label } = statConfig[type];
  const [accordionValue, setAccordionValue] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (expandAll !== null) {
      setAccordionValue(expandAll ? "details" : "");
    }
  }, [expandAll]);

  return (
    <Card className={`mb-4 ${borderColor} shadow-sm transition-shadow hover:shadow-md`}>
      <div className="p-4">
        <div className="flex justify-between items-start mb-2">
          <div className="flex items-center gap-2 text-md">
            <div className={`p-1.5 rounded-full ${bgColor}`}>
              <Icon className={`w-5 h-5 ${iconColor}`} />
            </div>
            <span className="font-medium">{label}</span>
          </div>
        </div>
        <div className="space-y-2 text-md">
          <Accordion
            type="single"
            collapsible={true}
            className="w-full"
            value={accordionValue}
            onValueChange={setAccordionValue}
          >
            <AccordionItem value="details" className="border-none">
              <AccordionTrigger className="py-2 text-left flex-row-reverse justify-end gap-2 no-underline hover:bg-gray-50 rounded-md px-2 transition-colors">
                <span className="font-medium text-gray-800">
                  {highlightMatch(knowledge.attributes.action, searchQuery)}
                </span>
              </AccordionTrigger>
              <AccordionContent className="pt-2">
                <div className="space-y-4 pl-2">
                  {(["conditions", "rationale"] as const).map(
                    (field) =>
                      knowledge.attributes[field] && (
                        <div key={field} className="pl-2">
                          <div className="font-semibold text-gray-700 mb-1">
                            {field === "conditions" ? "条件:" : "根拠:"}
                          </div>
                          {knowledge.attributes[field].details && (
                            <div className="ml-2 text-gray-600 bg-gray-50 p-3 rounded-md">
                              <div className="whitespace-pre-wrap leading-relaxed">
                                {highlightMatch(knowledge.attributes[field].details, searchQuery)}
                              </div>
                            </div>
                          )}
                        </div>
                      ),
                  )}
                  {knowledge.attributes.tips && (
                    <div className="pl-2">
                      <div className="font-semibold text-gray-700 mb-1">コツ:</div>
                      <div className="ml-2 text-gray-600 bg-gray-50 p-3 rounded-md">
                        <div className="whitespace-pre-wrap leading-relaxed">
                          {highlightMatch(knowledge.attributes.tips, searchQuery)}
                        </div>
                      </div>
                    </div>
                  )}
                  {(type === "updated" || type === "dialog") && (
                    <DialogHistoryPopup knowledge={knowledge} />
                  )}
                </div>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>
      </div>
    </Card>
  );
}

export default KnowledgeDashboard;

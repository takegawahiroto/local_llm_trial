import { useEffect, useState } from "react";
import { apiClient } from "@/api-client";
import type { DashboardData } from "../dashboard-data.js";

export function useKnowhows() {
  const [documents, setDocuments] = useState<DashboardData["documents"]>({});
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");

  useEffect(() => {
    const fetchKnowhows = async () => {
      setIsLoading(true);
      setError("");
      try {
        const res = await apiClient.GET("/api/knowhows", {});
        if (res.error) {
          console.error((res as any).error);
          return;
        }
        const docsObj = Object.assign({}, ...res.data);
        setDocuments(docsObj);
      } catch (err) {
        console.error("Error fetching documents:", err);
        setError((err as Error).message);
      } finally {
        setIsLoading(false);
      }
    };

    fetchKnowhows();
  }, []);

  return { documents, isLoading, error };
}

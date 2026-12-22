import axios from "axios";
import { PRESET_LOCATIONS } from "@/lib/constants";
import {
  DEFAULT_ANALYSIS_RESULT,
  generateMockAnalysis,
  generateMockChatReply,
  generateMockReport,
  getMockPixelInspection,
  MOCK_HEALTH,
  MOCK_VALIDATION_METRICS,
} from "@/lib/mockData";
import type {
  AnalysisResult,
  AnalysisStatusResponse,
  AnalyzeRequestPayload,
  GeoLocation,
  HealthResponse,
  LayerConfig,
  PixelInspectionResult,
  ReportPayload,
  ValidationMetrics,
} from "@/types";

const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK !== "false";

const apiClient = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000",
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const mockAnalysisCache = new Map<string, AnalysisResult>();
mockAnalysisCache.set(DEFAULT_ANALYSIS_RESULT.analysisId, DEFAULT_ANALYSIS_RESULT);

export const terraApi = {
  isMockMode(): boolean {
    return USE_MOCK;
  },

  async health(): Promise<HealthResponse> {
    if (USE_MOCK) {
      await delay(180);
      return MOCK_HEALTH;
    }
    const { data } = await apiClient.get<HealthResponse>("/api/health");
    return data;
  },

  async regions(): Promise<GeoLocation[]> {
    if (USE_MOCK) {
      await delay(150);
      return PRESET_LOCATIONS;
    }
    const { data } = await apiClient.get<GeoLocation[]>("/api/regions");
    return data;
  },

  async analyze(payload: AnalyzeRequestPayload): Promise<{ analysisId: string; result: AnalysisResult }> {
    if (USE_MOCK) {
      await delay(280);
      const result = generateMockAnalysis(payload);
      mockAnalysisCache.set(result.analysisId, result);
      return { analysisId: result.analysisId, result };
    }
    const { data } = await apiClient.post<{ analysisId: string; result: AnalysisResult }>(
      "/api/analyze",
      payload
    );
    return data;
  },

  async status(analysisId: string, progress = 100): Promise<AnalysisStatusResponse> {
    if (USE_MOCK) {
      await delay(120);
      return {
        analysisId,
        status: progress >= 100 ? "completed" : "processing",
        progress,
        stage: progress >= 100 ? "Completed" : "Running Siamese U-Net inference",
        etaSeconds: Math.max(0, Math.round((100 - progress) / 15)),
      };
    }
    const { data } = await apiClient.get<AnalysisStatusResponse>(`/api/status/${analysisId}`);
    return data;
  },

  async results(analysisId: string): Promise<AnalysisResult> {
    if (USE_MOCK) {
      await delay(200);
      return mockAnalysisCache.get(analysisId) ?? DEFAULT_ANALYSIS_RESULT;
    }
    const { data } = await apiClient.get<AnalysisResult>(`/api/results/${analysisId}`);
    return data;
  },

  async layers(analysisId: string): Promise<Partial<LayerConfig>[]> {
    if (USE_MOCK) {
      await delay(140);
      return [
        { id: "trueColor", visible: true, opacity: 100 },
        { id: "changeMask", visible: true, opacity: 75 },
        { id: "ndviHeatmap", visible: false, opacity: 65 },
        { id: "urbanGrowth", visible: true, opacity: 70 },
        { id: "waterBodies", visible: true, opacity: 72 },
        { id: "hotspots", visible: true, opacity: 100 },
      ];
    }
    const { data } = await apiClient.get<Partial<LayerConfig>[]>(`/api/layers/${analysisId}`);
    return data;
  },

  async pixel(
    analysisId: string,
    latitude: number,
    longitude: number
  ): Promise<PixelInspectionResult> {
    if (USE_MOCK) {
      await delay(160);
      return getMockPixelInspection(latitude, longitude);
    }
    const { data } = await apiClient.get<PixelInspectionResult>(`/api/pixel`, {
      params: { analysisId, latitude, longitude },
    });
    return data;
  },

  async validation(): Promise<ValidationMetrics> {
    if (USE_MOCK) {
      await delay(260);
      return MOCK_VALIDATION_METRICS;
    }
    const { data } = await apiClient.get<ValidationMetrics>("/api/validation");
    return data;
  },

  async chat(
    prompt: string,
    analysis: AnalysisResult
  ): Promise<{ reply: string; followUps: string[] }> {
    if (USE_MOCK) {
      await delay(650);
      return generateMockChatReply(prompt, analysis);
    }
    const { data } = await apiClient.post<{ reply: string; followUps: string[] }>("/api/chat", {
      prompt,
      analysisId: analysis.analysisId,
    });
    return data;
  },

  async report(analysis: AnalysisResult): Promise<ReportPayload> {
    if (USE_MOCK) {
      await delay(220);
      return generateMockReport(analysis);
    }
    const { data } = await apiClient.get<ReportPayload>(`/api/report/${analysis.analysisId}`);
    return data;
  },
};

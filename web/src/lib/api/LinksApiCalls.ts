import { httpClient } from "@/lib/api/client";
import { handleApiError } from "@/lib/httpClient";
import { API_ROUTES } from "@/shared/constants";
import type { AnalyzedLinkDetail, AnalyzedLinkSummary, ListLinksQueryParams, QueryNotesResponse } from "@/types/api";
import type { IngestVideoDto, IngestVideoResult } from "@/types/connections";
import type { ApiPaginatedResponse, ApiResponse, HttpClientInterface } from "@/types/http";

interface BackendLinksListResponse {
  items: AnalyzedLinkSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
  };
}

export class LinksApiCalls {
  constructor(private readonly client: HttpClientInterface) {}

  async list(params: ListLinksQueryParams = {}): Promise<ApiPaginatedResponse<AnalyzedLinkSummary>> {
    const result: ApiPaginatedResponse<AnalyzedLinkSummary> = {
      status: false,
      data: null,
      meta: null,
      message: "",
    };

    try {
      const searchParams = new URLSearchParams();
      if (params.page !== undefined) searchParams.set("page", String(params.page));
      if (params.limit !== undefined) searchParams.set("limit", String(params.limit));
      if (params.platform) searchParams.set("platform", params.platform);
      if (params.category) searchParams.set("category", params.category);
      if (params.status) searchParams.set("status", params.status);
      if (params.search) searchParams.set("search", params.search);

      const query = searchParams.toString();
      const { data } = await this.client.get({
        url: query ? `${API_ROUTES.links.list}?${query}` : API_ROUTES.links.list,
      });
      const raw = data as BackendLinksListResponse;
      const totalPages = Math.max(1, Math.ceil(raw.pagination.total / raw.pagination.limit));

      result.status = true;
      result.data = raw.items;
      result.meta = {
        total: raw.pagination.total,
        page: raw.pagination.page,
        limit: raw.pagination.limit,
        totalPages,
        hasPreviousPage: raw.pagination.page > 1,
        hasNextPage: raw.pagination.page < totalPages,
      };
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }

  async getById(id: string): Promise<ApiResponse<AnalyzedLinkDetail>> {
    const result: ApiResponse<AnalyzedLinkDetail> = {
      status: false,
      data: null,
      message: "",
    };

    try {
      const { data } = await this.client.get({
        url: API_ROUTES.links.detail(id),
      });
      result.status = true;
      result.data = data as AnalyzedLinkDetail;
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }

  async ingestVideo(body: IngestVideoDto): Promise<ApiResponse<IngestVideoResult>> {
    const result: ApiResponse<IngestVideoResult> = {
      status: false,
      data: null,
      message: "",
    };

    try {
      const { data } = await this.client.post({
        url: API_ROUTES.links.ingestVideo,
        body,
      });
      result.status = true;
      result.data = data as IngestVideoResult;
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }

  async retry(id: string): Promise<ApiResponse<IngestVideoResult>> {
    const result: ApiResponse<IngestVideoResult> = {
      status: false,
      data: null,
      message: "",
    };

    try {
      const { data } = await this.client.post({
        url: API_ROUTES.links.retry(id),
      });
      result.status = true;
      result.data = data as IngestVideoResult;
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }

  async queryNotes(question: string): Promise<ApiResponse<QueryNotesResponse>> {
    const result: ApiResponse<QueryNotesResponse> = {
      status: false,
      data: null,
      message: "",
    };

    try {
      const { data } = await this.client.post({
        url: API_ROUTES.links.query,
        body: { question },
      });
      result.status = true;
      result.data = data as QueryNotesResponse;
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }
}

export const linksApi = new LinksApiCalls(httpClient);

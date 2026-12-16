import { httpClient } from "@/lib/api/client";
import { handleApiError } from "@/lib/httpClient";
import { API_ROUTES } from "@/shared/constants";
import type { ConnectionsStatus, LinkMegaDto, TelegramTokenResult } from "@/types/connections";
import type { ApiResponse, HttpClientInterface } from "@/types/http";

export class ConnectionsApiCalls {
  constructor(private readonly client: HttpClientInterface) {}

  async getStatus(): Promise<ApiResponse<ConnectionsStatus>> {
    const result: ApiResponse<ConnectionsStatus> = { status: false, data: null, message: "" };
    try {
      const { data } = await this.client.get({ url: API_ROUTES.connections.status });
      result.status = true;
      result.data = data as ConnectionsStatus;
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }

  async getGitHubAuthUrl(): Promise<ApiResponse<{ url: string }>> {
    const result: ApiResponse<{ url: string }> = { status: false, data: null, message: "" };
    try {
      const { data } = await this.client.get({ url: API_ROUTES.connections.githubAuthUrl });
      result.status = true;
      result.data = data as { url: string };
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }

  async setGitHubRepo(repo: string): Promise<ApiResponse<{ repo: string }>> {
    const result: ApiResponse<{ repo: string }> = { status: false, data: null, message: "" };
    try {
      const { data } = await this.client.put({
        url: API_ROUTES.connections.githubRepo,
        body: { repo },
      });
      result.status = true;
      result.data = data as { repo: string };
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }

  async linkMega(body: LinkMegaDto): Promise<ApiResponse<{ connected: boolean; megaFolder: string }>> {
    const result: ApiResponse<{ connected: boolean; megaFolder: string }> = {
      status: false,
      data: null,
      message: "",
    };
    try {
      const { data } = await this.client.post({ url: API_ROUTES.connections.mega, body });
      result.status = true;
      result.data = data as { connected: boolean; megaFolder: string };
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }

  async generateTelegramToken(): Promise<ApiResponse<TelegramTokenResult>> {
    const result: ApiResponse<TelegramTokenResult> = { status: false, data: null, message: "" };
    try {
      const { data } = await this.client.post({ url: API_ROUTES.connections.telegramToken });
      result.status = true;
      result.data = data as TelegramTokenResult;
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }
}

export const connectionsApi = new ConnectionsApiCalls(httpClient);

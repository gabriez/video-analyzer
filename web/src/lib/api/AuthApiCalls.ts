import { httpClient, setStoredToken } from "@/lib/api/client";
import { handleApiError } from "@/lib/httpClient";
import type { AuthCredentialsDto, AuthSession } from "@/types/api";
import type { ApiResponse, HttpClientInterface } from "@/types/http";

export class AuthApiCalls {
  constructor(private readonly client: HttpClientInterface) {}

  async login(body: AuthCredentialsDto): Promise<ApiResponse<AuthSession>> {
    const result: ApiResponse<AuthSession> = {
      status: false,
      data: null,
      message: "",
    };

    try {
      const { data } = await this.client.post({ url: "/auth/login", body });
      const raw = data as { token: string; user: { id: string; email: string } };
      setStoredToken(raw.token);
      result.status = true;
      result.data = raw;
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }

  async register(body: AuthCredentialsDto): Promise<ApiResponse<AuthSession>> {
    const result: ApiResponse<AuthSession> = {
      status: false,
      data: null,
      message: "",
    };

    try {
      const { data } = await this.client.post({ url: "/auth/register", body });
      const raw = data as { token: string; user: { id: string; email: string } };
      setStoredToken(raw.token);
      result.status = true;
      result.data = raw;
      return result;
    } catch (error) {
      return handleApiError(error, result);
    }
  }

  logout(): void {
    setStoredToken(null);
  }
}

export const authApi = new AuthApiCalls(httpClient);

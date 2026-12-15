import type { Axios, AxiosError } from "axios";

import type {
  ApiErrorPayload,
  ApiPaginatedResponse,
  ApiResponse,
  DeleteParams,
  GetParams,
  HttpClientInterface,
  PostParams,
  PutParams,
  TokenProvider,
} from "@/types/http";

export class HttpClient implements HttpClientInterface {
  private readonly defaultHeaders = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };

  constructor(
    private readonly baseUrl: string,
    private readonly http: Axios,
    private readonly tokenProvider?: TokenProvider,
  ) {}

  async getAuthorization() {
    const token = this.tokenProvider ? await this.tokenProvider() : null;
    return { token };
  }

  private async composeHeaders(customHeaders: object = {}, omitContentType = false) {
    const { token } = await this.getAuthorization();
    const headers: Record<string, unknown> = { ...this.defaultHeaders };

    if (omitContentType) {
      delete headers["Content-Type"];
    }

    return {
      ...headers,
      ...customHeaders,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }

  readUrl(uri: string) {
    return uri.startsWith("http://") || uri.startsWith("https://") ? uri : `${this.baseUrl}${uri}`;
  }

  async get({ url = "", headers = {}, options = {} }: GetParams) {
    const { headers: optionHeaders, ...restOptions } = options;
    return this.http.get(this.readUrl(url), {
      headers: await this.composeHeaders({ ...headers, ...optionHeaders }),
      ...restOptions,
    });
  }

  async post({ url = "", body, headers = {}, options = {} }: PostParams) {
    const { headers: optionHeaders, ...restOptions } = options;
    const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
    return this.http.post(this.readUrl(url), body, {
      headers: await this.composeHeaders({ ...headers, ...optionHeaders }, isFormData),
      ...restOptions,
    });
  }

  async put({ url = "", body = {}, headers = {}, options = {} }: PutParams) {
    const { headers: optionHeaders, ...restOptions } = options;
    const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
    return this.http.put(this.readUrl(url), body, {
      headers: await this.composeHeaders({ ...headers, ...optionHeaders }, isFormData),
      ...restOptions,
    });
  }

  async patch({ url = "", body = {}, headers = {}, options = {} }: PutParams) {
    const { headers: optionHeaders, ...restOptions } = options;
    const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
    return this.http.patch(this.readUrl(url), body, {
      headers: await this.composeHeaders({ ...headers, ...optionHeaders }, isFormData),
      ...restOptions,
    });
  }

  async delete({ url = "", headers = {}, options = {} }: DeleteParams) {
    const { headers: optionHeaders, ...restOptions } = options;
    return this.http.delete(this.readUrl(url), {
      headers: await this.composeHeaders({ ...headers, ...optionHeaders }),
      ...restOptions,
    });
  }
}

export default HttpClient;

export function handleApiError<T, R extends ApiResponse<T> | ApiPaginatedResponse<T> = ApiResponse<T>>(error: unknown, result: R): R {
  const axiosError = error as AxiosError<ApiErrorPayload>;
  const message = axiosError.response?.data?.message ?? axiosError.response?.data?.error;

  result.status = false;
  result.message = message || "Ocurrió un error inesperado.";
  result.errors = axiosError.response?.data?.errors ?? [];
  return result;
}

import axios from "axios";

import HttpClient from "@/lib/httpClient";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "/api";
export const AUTH_TOKEN_STORAGE_KEY = "va_auth_token";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  return window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") {
    return;
  }
  if (token) {
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  }
}

export const httpClient = new HttpClient(API_BASE_URL, axios, () => getStoredToken());

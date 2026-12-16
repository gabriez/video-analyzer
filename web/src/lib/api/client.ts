import axios from "axios";

import HttpClient from "@/lib/httpClient";
import { STORAGE_KEYS } from "@/shared/constants";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "/api";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  return window.localStorage.getItem(STORAGE_KEYS.authToken);
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") {
    return;
  }
  if (token) {
    window.localStorage.setItem(STORAGE_KEYS.authToken, token);
  } else {
    window.localStorage.removeItem(STORAGE_KEYS.authToken);
  }
}

export const httpClient = new HttpClient(API_BASE_URL, axios, () => getStoredToken());

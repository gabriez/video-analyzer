export interface ConnectionsStatus {
  github: {
    connected: boolean;
    repo: string | null;
  };
  mega: {
    connected: boolean;
    megaFolder: string;
  };
  telegram: {
    connected: boolean;
  };
}

export interface IngestVideoDto {
  url: string;
  user_query?: string;
}

export interface IngestVideoResult {
  link_id: string;
  status: string;
  retried?: boolean;
  deduplicated?: boolean;
}

export interface LinkMegaDto {
  email: string;
  password: string;
  secondFactorCode?: string;
  megaFolder?: string;
}

export interface TelegramTokenResult {
  deepLink: string;
  expiresAt: string;
}

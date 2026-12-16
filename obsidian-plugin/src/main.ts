import { Notice, Plugin } from "obsidian";

import { BackendAuthError, BackendClient } from "./api/backendClient";
import { VideoAnalyzerSettingTab } from "./settings";
import { syncNotesToVault, type VaultAdapterLike } from "./sync/noteSync";
import { DEFAULT_SETTINGS, type VideoAnalyzerSettings } from "./types";

export default class VideoAnalyzerSyncPlugin extends Plugin {
  settings: VideoAnalyzerSettings = { ...DEFAULT_SETTINGS };
  private readonly client = new BackendClient();
  private autoSyncIntervalId: number | null = null;
  private isSyncing = false;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.addSettingTab(new VideoAnalyzerSettingTab(this.app, this));

    this.addRibbonIcon("refresh-cw", "Sync Video Analyzer notes", () => {
      void this.runSync(true);
    });

    this.addCommand({
      id: "sync-video-analyzer-notes",
      name: "Sync notes from backend",
      callback: () => {
        void this.runSync(true);
      },
    });

    this.configureAutoSync();
  }

  onunload(): void {
    this.clearAutoSyncInterval();
  }

  async loadSettings(): Promise<void> {
    const loaded = (await this.loadData()) as Partial<VideoAnalyzerSettings> | null;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...loaded,
      syncedLinks: loaded?.syncedLinks ?? {},
    };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  async signIn(password: string): Promise<void> {
    const result = await this.client.login(this.settings.backendUrl, this.settings.email, password);
    this.settings.jwtToken = result.token;
    this.settings.email = result.user.email;
    await this.saveSettings();
  }

  configureAutoSync(): void {
    this.clearAutoSyncInterval();

    const minutes = this.settings.autoSyncIntervalMinutes;
    if (minutes > 0) {
      const intervalMs = minutes * 60 * 1000;
      this.autoSyncIntervalId = this.registerInterval(
        window.setInterval(() => {
          void this.runSync(false);
        }, intervalMs),
      );
    }
  }

  async runSync(showFeedback: boolean): Promise<void> {
    if (this.isSyncing) {
      if (showFeedback) {
        new Notice("Video Analyzer sync is already in progress.");
      }
      return;
    }

    this.isSyncing = true;
    try {
      const result = await syncNotesToVault(this.client, this.app.vault as unknown as VaultAdapterLike, this.settings, () => this.saveSettings());

      if (showFeedback || result.created > 0 || result.updated > 0) {
        new Notice(`Video Analyzer sync complete: ${result.created} created, ${result.updated} updated, ${result.skipped} unchanged.`);
      }
    } catch (error) {
      if (error instanceof BackendAuthError) {
        this.settings.jwtToken = "";
        await this.saveSettings();
      }
      if (showFeedback) {
        const message = error instanceof Error ? error.message : "Unknown error";
        new Notice(`Video Analyzer sync failed: ${message}`);
      }
    } finally {
      this.isSyncing = false;
    }
  }

  private clearAutoSyncInterval(): void {
    if (this.autoSyncIntervalId !== null) {
      window.clearInterval(this.autoSyncIntervalId);
      this.autoSyncIntervalId = null;
    }
  }
}

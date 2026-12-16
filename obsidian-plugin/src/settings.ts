import { type App, Notice, PluginSettingTab, Setting } from "obsidian";

import type VideoAnalyzerSyncPlugin from "./main";

export class VideoAnalyzerSettingTab extends PluginSettingTab {
  private passwordInput = "";

  constructor(
    app: App,
    private readonly plugin: VideoAnalyzerSyncPlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "Video Analyzer Sync" });

    new Setting(containerEl)
      .setName("Backend URL")
      .setDesc("Base URL of your Video Analyzer backend (e.g. http://localhost:3000)")
      .addText((text) =>
        text
          .setPlaceholder("http://localhost:3000")
          .setValue(this.plugin.settings.backendUrl)
          .onChange(async (value) => {
            this.plugin.settings.backendUrl = value.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Email")
      .setDesc("Account email used to authenticate with the backend")
      .addText((text) =>
        text
          .setPlaceholder("user@example.com")
          .setValue(this.plugin.settings.email)
          .onChange(async (value) => {
            this.plugin.settings.email = value.trim();
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Password")
      .setDesc("Used only to obtain a JWT token; never saved to disk")
      .addText((text) => {
        text.inputEl.type = "password";
        text
          .setPlaceholder("Enter password")
          .setValue(this.passwordInput)
          .onChange((value) => {
            this.passwordInput = value;
          });
      });

    const isSignedIn = Boolean(this.plugin.settings.jwtToken);
    new Setting(containerEl)
      .setName("Authentication")
      .setDesc(isSignedIn ? `Signed in as ${this.plugin.settings.email || "user"}` : "Not signed in")
      .addButton((button) =>
        button
          .setButtonText(isSignedIn ? "Refresh Token" : "Sign In")
          .setCta()
          .onClick(async () => {
            if (!this.plugin.settings.backendUrl || !this.plugin.settings.email || !this.passwordInput) {
              new Notice("Please enter Backend URL, Email, and Password.");
              return;
            }
            button.setDisabled(true);
            try {
              await this.plugin.signIn(this.passwordInput);
              this.passwordInput = "";
              new Notice("Signed in to Video Analyzer backend.");
              this.display();
            } catch (error) {
              const message = error instanceof Error ? error.message : "Login failed";
              new Notice(`Sign in failed: ${message}`);
            } finally {
              button.setDisabled(false);
            }
          }),
      )
      .addExtraButton((button) =>
        button
          .setIcon("log-out")
          .setTooltip("Sign out (clear token)")
          .setDisabled(!isSignedIn)
          .onClick(async () => {
            this.plugin.settings.jwtToken = "";
            await this.plugin.saveSettings();
            new Notice("Signed out.");
            this.display();
          }),
      );

    new Setting(containerEl)
      .setName("Target Vault folder")
      .setDesc("Notes are organized as <folder>/<platform>/<category>/<title>.md")
      .addText((text) =>
        text
          .setPlaceholder("Video Analyzer")
          .setValue(this.plugin.settings.targetFolder)
          .onChange(async (value) => {
            this.plugin.settings.targetFolder = value.trim() || "Video Analyzer";
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Auto-sync interval")
      .setDesc("Automatically pull new completed notes in the background")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("0", "Manual only")
          .addOption("15", "Every 15 minutes")
          .addOption("30", "Every 30 minutes")
          .addOption("60", "Every 60 minutes")
          .setValue(String(this.plugin.settings.autoSyncIntervalMinutes))
          .onChange(async (value) => {
            this.plugin.settings.autoSyncIntervalMinutes = Number.parseInt(value, 10) || 0;
            await this.plugin.saveSettings();
            this.plugin.configureAutoSync();
          }),
      );

    new Setting(containerEl)
      .setName("Manual sync")
      .setDesc("Fetch all completed video notes from the backend into your Vault")
      .addButton((button) =>
        button
          .setButtonText("Sync Now")
          .setCta()
          .onClick(async () => {
            button.setDisabled(true);
            try {
              await this.plugin.runSync(true);
            } finally {
              button.setDisabled(false);
            }
          }),
      );
  }
}

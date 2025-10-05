import { Env } from "./types";

/**
 * Discord API client for handling webhooks and file uploads
 */
export class DiscordClient {
  constructor(private env: Env) {}

  /**
   * Create a new thread for file upload
   */
  async createThread(filename: string): Promise<string> {
    // Mock for development
    if (this.env.ENVIRONMENT === "development") {
      const mockThreadId = `mock-thread-${Date.now()}-${Math.random()
        .toString(36)
        .substr(2, 9)}`;
      console.log(
        `[DISCORD MOCK] Created thread for ${filename}: ${mockThreadId}`
      );
      return mockThreadId;
    }

    const response = await fetch(
      `https://discord.com/api/v10/channels/${this.env.DISCORD_THREAD_CHANNEL_ID}/threads`,
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${this.env.DISCORD_BOT_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: `Upload: ${filename}`,
          type: 11, // PUBLIC_THREAD
          auto_archive_duration: 1440, // 24 hours
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to create Discord thread: ${response.status}`);
    }

    const thread = (await response.json()) as { id: string };
    return thread.id;
  }

  /**
   * Upload a file chunk to Discord thread
   */
  async uploadChunk(
    threadId: string,
    partNumber: number,
    chunk: ArrayBuffer,
    filename: string
  ): Promise<{ messageId: string; attachmentId: string }> {
    // Mock for development
    if (this.env.ENVIRONMENT === "development") {
      const mockMessageId = `mock-msg-${Date.now()}-${partNumber}`;
      const mockAttachmentId = `mock-att-${Date.now()}-${partNumber}`;
      console.log(
        `[DISCORD MOCK] Uploaded chunk ${partNumber} for ${filename}: ${chunk.byteLength} bytes`
      );
      return { messageId: mockMessageId, attachmentId: mockAttachmentId };
    }

    const formData = new FormData();
    formData.append(
      "files[0]",
      new File([chunk], `${filename}.part${partNumber}`)
    );
    formData.append(
      "payload_json",
      JSON.stringify({
        content: `Part ${partNumber}`,
      })
    );

    const response = await fetch(
      `https://discord.com/api/v10/channels/${threadId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${this.env.DISCORD_BOT_TOKEN}`,
        },
        body: formData,
      }
    );

    if (!response.ok) {
      const error = await response.text();
      throw new Error(
        `Failed to upload chunk to Discord: ${response.status} - ${error}`
      );
    }

    const message = (await response.json()) as {
      id: string;
      attachments: Array<{ id: string; url: string }>;
    };
    const attachment = message.attachments[0];

    if (!attachment) {
      throw new Error("No attachment found in Discord message");
    }

    return {
      messageId: message.id,
      attachmentId: attachment.id,
    };
  }

  /**
   * Get refreshed download URL for a Discord attachment
   */
  async getAttachmentUrl(threadId: string, messageId: string): Promise<string> {
    // Mock for development
    if (this.env.ENVIRONMENT === "development") {
      const mockUrl = `https://mock.discord.cdn/attachments/${threadId}/${messageId}/file.bin`;
      console.log(
        `[DISCORD MOCK] Generated attachment URL for ${messageId}: ${mockUrl}`
      );
      return mockUrl;
    }

    const response = await fetch(
      `https://discord.com/api/v10/channels/${threadId}/messages/${messageId}`,
      {
        headers: {
          Authorization: `Bot ${this.env.DISCORD_BOT_TOKEN}`,
        },
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to get Discord message: ${response.status}`);
    }

    const message = (await response.json()) as {
      attachments: Array<{ url: string }>;
    };
    const attachment = message.attachments[0];

    if (!attachment) {
      throw new Error("No attachment found in Discord message");
    }

    return attachment.url;
  }

  /**
   * Delete a Discord thread (for cleanup)
   */
  async deleteThread(threadId: string): Promise<void> {
    // Mock for development
    if (this.env.ENVIRONMENT === "development") {
      console.log(`[DISCORD MOCK] Deleted thread: ${threadId}`);
      return;
    }

    const response = await fetch(
      `https://discord.com/api/v10/channels/${threadId}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bot ${this.env.DISCORD_BOT_TOKEN}`,
        },
      }
    );

    if (!response.ok && response.status !== 404) {
      console.warn(`Failed to delete Discord thread: ${response.status}`);
    }
  }
}

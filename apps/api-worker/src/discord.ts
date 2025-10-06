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
    filename: string,
    totalParts: number = 1
  ): Promise<{ messageId: string; attachmentId: string }> {
    // For single part files, don't add .part1 suffix
    const uploadFilename =
      totalParts === 1 ? filename : `${filename}.part${partNumber}`;

    const formData = new FormData();
    formData.append("files[0]", new File([chunk], uploadFilename));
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

    console.log(`[DISCORD] Raw attachment URL: ${attachment.url}`);
    return attachment.url;
  }

  /**
   * Delete a Discord thread (for cleanup)
   */
  async deleteThread(threadId: string): Promise<void> {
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

  /**
   * Get messages from Discord thread
   */
  async getThreadMessages(threadId: string): Promise<
    Array<{
      id: string;
      content?: string;
      attachments: Array<{ id: string; url: string; size?: number }>;
    }>
  > {
    const response = await fetch(
      `https://discord.com/api/v10/channels/${threadId}/messages?limit=100`,
      {
        headers: {
          Authorization: `Bot ${this.env.DISCORD_BOT_TOKEN}`,
        },
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to get Discord messages: ${response.status}`);
    }

    const messages = (await response.json()) as Array<{
      id: string;
      content?: string;
      attachments: Array<{ id: string; url: string; size?: number }>;
    }>;

    // Sort by message creation (oldest first) - Discord returns newest first
    return messages.reverse();
  }
}

import { PermissionFlagsBits, type Message } from "discord.js";
import {
  MAX_PER_GUILD,
  addSubscription,
  isBotOwner,
  checkTargetChannel,
  displayOf,
  isForumLike,
  listSubscriptions,
  removeSubscription,
} from "./twitterWatcher.js";

export const TWITTER_COMMAND_NAMES: string[] = ["twitterset", "twitterdel", "twitterlist"];
const USERNAME_RE = /^[A-Za-z0-9_]{1,15}$/;

const USAGE = [
  "**使い方**",
  "`s.twitterset ユーザー名 #チャンネル` : 監視を追加/送信先を変更(送信先はチャンネル、フォーラム、フォーラム内の投稿(IDやリンクも可)。省略するとコマンドを打った場所)",
  "`s.twitterdel ユーザー名` : 監視を削除",
  "`s.twitterlist` : 設定一覧",
].join("\n");

function parseChannelId(arg: string | undefined, fallback: string): string | null {
  if (!arg) return fallback;
  const m =
    arg.match(/^<#(\d+)>$/) ??
    arg.match(/^(\d{17,20})$/) ??
    arg.match(/discord(?:app)?\.com\/channels\/\d+\/(\d+)/); // チャンネル/投稿のリンクもOK
  return m ? m[1] : null;
}

async function handleTwitterCommandInner(message: Message, commandText: string): Promise<boolean> {
  if (message.author.bot || !message.guild) return false;

  const [cmdRaw, ...args] = commandText.trim().split(/\s+/);
  const cmd = cmdRaw?.toLowerCase();
  if (!cmd || !TWITTER_COMMAND_NAMES.includes(cmd)) return false;

  const reply = (content: string) =>
    message.reply({ content, allowedMentions: { repliedUser: false } });

  // 監視はサーバー全体に影響するため、「サーバー管理」権限を持つ人か、Botオーナーのみ許可
  if (!isBotOwner(message.author.id) && !message.member?.permissions.has(PermissionFlagsBits.ManageGuild)) {
    await reply("このコマンドには「サーバー管理」権限が必要です。");
    return true;
  }

  if (cmd === "twitterlist") {
    const subs = await listSubscriptions(message.guild.id);
    await reply(
      subs.length === 0
        ? "設定はありません。\n" + USAGE
        : `**設定一覧** (${subs.length}/${MAX_PER_GUILD})\n` +
            subs.map((s) => `@${displayOf(s)} → <#${s.channelId}>`).join("\n"),
    );
    return true;
  }

  const username = args[0]?.replace(/^@/, "");
  if (!username || !USERNAME_RE.test(username)) {
    await reply("ユーザー名を正しく指定してください。\n" + USAGE);
    return true;
  }

  if (cmd === "twitterdel") {
    const removed = await removeSubscription(message.guild.id, username);
    await reply(removed ? `@${username} の監視を削除しました。` : `@${username} は設定されていません。`);
    return true;
  }

  // twitterset
  const channelId = parseChannelId(args[1], message.channelId);
  const channel = channelId ? await message.guild.channels.fetch(channelId).catch(() => null) : null;
  const problem = checkTargetChannel(channel, message.guild.members.me);
  if (!channel || problem) {
    await reply(problem ?? "送信先チャンネルを正しく指定してください(例: #general)。");
    return true;
  }

  const result = await addSubscription({
    guildId: message.guild.id,
    username,
    channelId: channel.id,
  });

  if (!result.ok) await reply(result.reason);
  else
    await reply(
      `@${username} の新規ツイートを <#${channel.id}> に送信します。` +
        (result.updated ? "(送信先を更新しました)" : "") +
        (isForumLike(channel) ? "\n(フォーラムには、ツイートごとに新しい投稿を作成します)" : ""),
    );
  return true;
}

export async function handleTwitterCommand(message: Message, commandText: string): Promise<boolean> {
  try {
    return await handleTwitterCommandInner(message, commandText);
  } catch (e) {
    console.error("[twitter] コマンド処理エラー:", e);
    await message
      .reply({
        content: "エラーが発生しました。しばらくしてからもう一度お試しください。",
        allowedMentions: { repliedUser: false },
      })
      .catch(() => {});
    return true;
  }
}

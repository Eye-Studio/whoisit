import { BadRequestException, Injectable, OnModuleDestroy, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';

type TelegramUpdate = {
  message?: {
    chat?: { id?: number };
    from?: { id?: number };
    text?: string;
    contact?: {
      phone_number?: string;
      user_id?: number;
    };
  };
};

const VERIFICATION_TTL_MS = 10 * 60 * 1000;
const TELEGRAM_CHAT_TOKEN_TTL_SECONDS = 10 * 60;

@Injectable()
export class PhoneVerificationService implements OnModuleInit, OnModuleDestroy {
  private pollingAbortController?: AbortController;
  private pollingOffset: number | undefined;

  constructor(
    private prisma: PrismaService,
    private redis: RedisService,
  ) {}

  onModuleInit() {
    if (process.env.TELEGRAM_UPDATES_MODE !== 'polling') return;
    this.pollingAbortController = new AbortController();
    void this.runTelegramPolling(this.pollingAbortController.signal);
  }

  onModuleDestroy() {
    this.pollingAbortController?.abort();
  }

  async start(userId: string | null, phoneNumber: string) {
    const normalizedPhone = this.normalizePhoneNumber(phoneNumber);
    const phoneNumberHash = this.hashPhoneNumber(normalizedPhone);
    const token = randomUUID();
    const expiresAt = new Date(Date.now() + VERIFICATION_TTL_MS);
    const phoneLast4 = normalizedPhone.slice(-4);

    const verification = await this.prisma.phoneVerification.create({
      data: {
        token,
        userId: userId || undefined,
        phoneNumberHash,
        phoneLast4,
        expiresAt,
      },
    });

    const telegramBotUsername = process.env.TELEGRAM_BOT_USERNAME;
    const telegramUrl = telegramBotUsername
      ? `https://t.me/${telegramBotUsername.replace(/^@/, '')}?start=verify_${token}`
      : undefined;

    return {
      token,
      telegramUrl,
      telegramStartPayload: `verify_${token}`,
      expiresAt,
      phoneLast4,
      hasLinkedUser: Boolean(verification.userId),
    };
  }

  async getStatus(userId: string | null, token: string) {
    const verification = await this.prisma.phoneVerification.findUnique({
      where: { token },
      select: {
        userId: true,
        status: true,
        expiresAt: true,
        phoneLast4: true,
      },
    });

    if (!verification || (userId && verification.userId && verification.userId !== userId)) {
      throw new UnauthorizedException();
    }

    if (verification.status === 'PENDING' && verification.expiresAt <= new Date()) {
      await this.prisma.phoneVerification.update({
        where: { token },
        data: { status: 'EXPIRED' },
      });
      return { status: 'EXPIRED', phoneLast4: verification.phoneLast4 };
    }

    return {
      status: verification.status,
      phoneLast4: verification.phoneLast4,
    };
  }

  async createSessionForVerifiedPhone(token: string) {
    const verification = await this.prisma.phoneVerification.findUnique({
      where: { token },
      select: {
        userId: true,
        status: true,
        expiresAt: true,
      },
    });

    if (!verification || verification.status !== 'VERIFIED' || !verification.userId) {
      throw new UnauthorizedException();
    }

    return verification.userId;
  }

  async handleTelegramUpdate(update: TelegramUpdate) {
    const message = update.message;
    const chatId = message?.chat?.id;
    if (!message || !chatId) return { ok: true };

    if (message.text?.startsWith('/start verify_')) {
      const token = message.text.replace('/start verify_', '').trim().split(/\s+/)[0];
      await this.handleTelegramStart(chatId, token);
      return { ok: true };
    }

    if (message.contact?.phone_number) {
      await this.handleTelegramContact(
        chatId,
        message.from?.id,
        message.contact.user_id,
        message.contact.phone_number,
      );
    }

    return { ok: true };
  }

  private async handleTelegramStart(chatId: number, token: string) {
    const verification = await this.prisma.phoneVerification.findUnique({
      where: { token },
    });

    if (!verification || verification.status !== 'PENDING' || verification.expiresAt <= new Date()) {
      await this.sendTelegramMessage(chatId, 'Запрос привязки номера истек. Запусти привязку заново в приложении.');
      return;
    }

    await this.redis.raw.set(
      this.getTelegramChatTokenKey(chatId),
      token,
      'EX',
      TELEGRAM_CHAT_TOKEN_TTL_SECONDS,
    );

    await this.sendTelegramMessage(chatId, 'Поделись своим номером через кнопку ниже, чтобы привязать его к Кто Там.', {
      keyboard: [[{ text: 'Поделиться номером', request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    });
  }

  private async handleTelegramContact(
    chatId: number,
    telegramUserId: number | undefined,
    contactUserId: number | undefined,
    phoneNumber: string,
  ) {
    if (!telegramUserId || contactUserId !== telegramUserId) {
      await this.sendTelegramMessage(chatId, 'Нужно отправить именно свой контакт через кнопку Telegram.');
      return;
    }

    const token = await this.redis.raw.get(this.getTelegramChatTokenKey(chatId));
    if (!token) {
      await this.sendTelegramMessage(chatId, 'Запрос привязки не найден. Запусти привязку заново в приложении.');
      return;
    }

    const normalizedPhone = this.normalizePhoneNumber(phoneNumber);
    const phoneNumberHash = this.hashPhoneNumber(normalizedPhone);
    const verification = await this.prisma.phoneVerification.findUnique({
      where: { token },
    });

    if (!verification || verification.status !== 'PENDING' || verification.expiresAt <= new Date()) {
      await this.sendTelegramMessage(chatId, 'Запрос привязки номера истек. Запусти привязку заново в приложении.');
      return;
    }

    if (verification.phoneNumberHash !== phoneNumberHash) {
      await this.sendTelegramMessage(chatId, 'Этот номер не совпадает с номером, который ты ввел в приложении.');
      return;
    }

    const existingPhoneUser = await this.prisma.user.findUnique({
      where: { phoneNumberHash },
      select: { id: true, shareId: true },
    });

    if (verification.userId && existingPhoneUser && existingPhoneUser.id !== verification.userId) {
      await this.sendTelegramMessage(chatId, 'Этот номер уже привязан к другому аккаунту.');
      return;
    }

    const user =
      (verification.userId &&
        (await this.prisma.user.update({
          where: { id: verification.userId },
          data: {
            phoneNumberHash,
            phoneLast4: normalizedPhone.slice(-4),
            phoneVerifiedAt: new Date(),
            telegramUserId: String(telegramUserId),
            telegramChatId: String(chatId),
          },
          select: { id: true, shareId: true },
        }))) ||
      existingPhoneUser ||
      (await this.prisma.user.create({
        data: {
          phoneNumberHash,
          phoneLast4: normalizedPhone.slice(-4),
          phoneVerifiedAt: new Date(),
          telegramUserId: String(telegramUserId),
          telegramChatId: String(chatId),
        },
        select: { id: true, shareId: true },
      }));

    await this.prisma.phoneVerification.update({
      where: { token },
      data: {
        status: 'VERIFIED',
        userId: user.id,
      },
    });
    await this.redis.raw.del(this.getTelegramChatTokenKey(chatId));

    const profileUrl = this.getProfileUrl(user.shareId);
    await this.sendTelegramMessage(chatId, 'Готово, номер привязан к Кто Там.', {
      remove_keyboard: true,
    });
    await this.sendTelegramMessage(chatId, 'Открой свой профиль по кнопке ниже.', {
      inline_keyboard: [[{ text: 'Открыть профиль', url: profileUrl }]],
    });
  }

  private normalizePhoneNumber(value: string) {
    const trimmed = value.trim();
    const digits = trimmed.replace(/\D/g, '');

    if (digits.length === 11 && digits.startsWith('8')) return `+7${digits.slice(1)}`;
    if (digits.length >= 10 && digits.length <= 15) {
      return trimmed.startsWith('+') ? `+${digits}` : `+${digits}`;
    }

    throw new BadRequestException('Invalid phone number');
  }

  private hashPhoneNumber(phoneNumber: string) {
    const secret = process.env.PHONE_HASH_SECRET;
    if (!secret) throw new BadRequestException('Missing PHONE_HASH_SECRET');
    return createHash('sha256').update(`${secret}:${phoneNumber}`).digest('hex');
  }

  private getTelegramChatTokenKey(chatId: number) {
    return `telegram-phone-verification:${chatId}`;
  }

  private getProfileUrl(shareId: string) {
    const base = process.env.AUTH_CALLBACK_BASE || 'https://whoisit.site';
    return `${base.replace(/\/$/, '')}/u/${shareId}`;
  }

  private async sendTelegramMessage(chatId: number, text: string, replyMarkup?: Record<string, unknown>) {
    const token = process.env.TELEGRAM_APP_BOT_TOKEN;
    if (!token) return;

    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        reply_markup: replyMarkup,
      }),
    });
    if (!res.ok) {
      console.error('[telegram] sendMessage failed', await res.text());
    }
  }

  private async runTelegramPolling(signal: AbortSignal) {
    const token = process.env.TELEGRAM_APP_BOT_TOKEN;
    if (!token) {
      console.warn('[telegram] polling disabled: missing TELEGRAM_APP_BOT_TOKEN');
      return;
    }

    console.log('[telegram] polling started');
    await this.deleteTelegramWebhook(token);

    while (!signal.aborted) {
      try {
        const updates = await this.getTelegramUpdates(token, signal);
        for (const update of updates) {
          this.pollingOffset = update.update_id + 1;
          await this.handleTelegramUpdate(update);
        }
      } catch (error) {
        if (signal.aborted) break;
        console.error('[telegram] polling failed', error);
        await this.delay(2000, signal);
      }
    }
  }

  private async deleteTelegramWebhook(token: string) {
    const body = new URLSearchParams({ drop_pending_updates: 'false' });
    const res = await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, {
      method: 'POST',
      body,
    });
    if (!res.ok) {
      console.error('[telegram] deleteWebhook failed', await res.text());
    }
  }

  private async getTelegramUpdates(token: string, signal: AbortSignal): Promise<Array<TelegramUpdate & { update_id: number }>> {
    const params = new URLSearchParams({
      timeout: '50',
      allowed_updates: JSON.stringify(['message']),
    });
    if (this.pollingOffset !== undefined) {
      params.set('offset', String(this.pollingOffset));
    }

    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?${params.toString()}`, {
      signal,
    });
    const json = await res.json();
    if (!res.ok || !json.ok) {
      throw new Error(JSON.stringify(json));
    }
    return json.result || [];
  }

  private delay(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve) => {
      const timeout = setTimeout(resolve, ms);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timeout);
          resolve();
        },
        { once: true },
      );
    });
  }
}

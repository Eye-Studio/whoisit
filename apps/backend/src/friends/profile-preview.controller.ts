import { Controller, Get, Header, Param, Res } from '@nestjs/common';
import { Response } from 'express';
import { FriendsService } from './friends.service';

@Controller()
export class ProfilePreviewController {
  constructor(private friendsService: FriendsService) {}

  @Get('u/:shareId')
  @Header('Cache-Control', 'public, max-age=60, s-maxage=300')
  async profilePage(@Param('shareId') shareId: string, @Res() res: Response) {
    const preview = await this.friendsService.getProfilePreview(shareId);
    const publicBaseUrl = this.publicBaseUrl();
    const profileUrl = `${publicBaseUrl}/u/${encodeURIComponent(preview.profile.shareId)}`;
    const imageUrl = this.absoluteUrl(preview.imageUrl, publicBaseUrl) || `${publicBaseUrl}/icons/icon-512.png`;

    const meta = this.buildMetaTags({
      title: preview.title,
      description: preview.description,
      url: profileUrl,
      imageUrl,
    });

    res.type('html').send(await this.renderSpaHtml(meta));
  }

  private async renderSpaHtml(meta: string) {
    const frontendUrl = (process.env.FRONTEND_INTERNAL_URL || process.env.FRONTEND_URL || 'http://frontend:80').replace(/\/$/, '');

    try {
      const response = await fetch(frontendUrl, {
        signal: AbortSignal.timeout(2_500),
      });
      if (!response.ok) throw new Error(`Frontend returned ${response.status}`);

      const html = await response.text();
      if (html.includes('</head>')) {
        return html.replace('</head>', `${meta}\n  </head>`);
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn(`[profile-preview] failed to load frontend index: ${(error as Error).message}`);
    }

    return `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
${meta}
  </head>
  <body>
    <script>window.location.replace('/');</script>
  </body>
</html>`;
  }

  private buildMetaTags(input: { title: string; description: string; url: string; imageUrl: string }) {
    const title = this.escapeHtml(input.title);
    const description = this.escapeHtml(input.description);
    const url = this.escapeHtml(input.url);
    const imageUrl = this.escapeHtml(input.imageUrl);

    return `    <title>${title}</title>
    <meta name="description" content="${description}" />
    <meta property="og:type" content="profile" />
    <meta property="og:site_name" content="Кто Там" />
    <meta property="og:title" content="${title}" />
    <meta property="og:description" content="${description}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${imageUrl}" />
    <meta property="og:image:secure_url" content="${imageUrl}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${title}" />
    <meta name="twitter:description" content="${description}" />
    <meta name="twitter:image" content="${imageUrl}" />`;
  }

  private publicBaseUrl() {
    const frontendUrl = process.env.FRONTEND_URL?.replace(/\/$/, '');
    if (frontendUrl) return frontendUrl;

    const domain = process.env.PROJECT_WHOISIT_DOMAIN || 'whoisit.site';
    return `https://${domain}`;
  }

  private absoluteUrl(value: string | null, baseUrl: string) {
    if (!value) return null;
    try {
      return new URL(value, baseUrl).toString();
    } catch {
      return null;
    }
  }

  private escapeHtml(value: string) {
    return value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }
}

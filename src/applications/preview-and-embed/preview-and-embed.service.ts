import { Injectable } from '@angular/core';
import {KalturaFilterPager, KalturaWidget, WidgetAddAction} from 'kaltura-ngx-client';
import { KalturaClient } from 'kaltura-ngx-client';
import { Observable } from 'rxjs';
import { UiConfListAction } from 'kaltura-ngx-client';
import { KalturaUiConfFilter } from 'kaltura-ngx-client';
import { KalturaUiConfListResponse } from 'kaltura-ngx-client';
import { KalturaDetachedResponseProfile } from 'kaltura-ngx-client';
import { KalturaResponseProfileType } from 'kaltura-ngx-client';
import { ShortLinkAddAction } from 'kaltura-ngx-client';
import { KalturaShortLink } from 'kaltura-ngx-client';
import { KMCPermissions, KMCPermissionsService } from 'app-shared/kmc-shared/kmc-permissions';

export type EmbedConfig = {
    embedType: string;
    entryId: string;
    entryTitle?: string;
    ks: string;
    uiConfId: string;
    width: string;
    height: string;
    pid: number;
    serverUri: string;
    playerConfig: string;
    isPlaylist?: boolean;
    isPath?: boolean; // interactive video path (RAPT) playlist
    widgetId?: string;
}

// escape user controlled values (entry name, description etc.) before placing them in generated HTML
export function escapeHtml(value: any): string {
    return String(value === null || typeof value === 'undefined' ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// serialize a user controlled value as a JS string literal that cannot break out of the surrounding <script> tag
function toJsString(value: string): string {
    return JSON.stringify(value || '').replace(/</g, '\\u003c');
}

export type EmbedParams = {
    playerVersion: number;
    embedType: string;
    scriptUrl?: string;
    htmlContent?: string;
    embedParameters?: any;
    isPlaylist?: boolean;
    isPath?: boolean;
}

@Injectable()
export class PreviewEmbedService {

	constructor(private _kalturaClient: KalturaClient,
                private _permissionsService: KMCPermissionsService) {
	}

	listPlayers(isPlaylist: boolean = false, isPath: boolean = false): Observable<KalturaUiConfListResponse>{

        // allow both v2 and v7 players
		let tags = isPlaylist ? 'playlist,kalturaPlayerJs' : 'player';
        if (isPath || !this._permissionsService.hasPermission(KMCPermissions.FEATURE_ENABLE_V2_PLAYER)) {
            tags = 'kalturaPlayerJs'; // v7 only (interactive video paths are supported by v7 players only)
        }

		const filter = new KalturaUiConfFilter({
			'tagsMultiLikeOr': tags,
			'orderBy': '-updatedAt',
			'objTypeIn': '1,8,22,23',
			'creationModeEqual': 2
		});

		const pager = new KalturaFilterPager({
			'pageIndex': 1,
			'pageSize': 500
		});

		let responseProfile: KalturaDetachedResponseProfile = new KalturaDetachedResponseProfile({
			type: KalturaResponseProfileType.includeFields,
			fields: 'id,name,html5Url,createdAt,updatedAt,width,height,tags,objType' + (isPath ? ',confVars' : '')
		});

		return this._kalturaClient.request(new UiConfListAction({filter, pager}).setRequestOptions({
            responseProfile
        }));
	}

    generateWidget(entryId: string, pid: string): Observable<KalturaWidget> {
        return this._kalturaClient.request(new WidgetAddAction({widget: new KalturaWidget({
                entryId,
                sourceWidgetId: `_${pid}`,
                enforceEntitlement: false,
                privileges: `sview:${entryId}`
            })}
        ));
    }

	generateShortLink(url: string): Observable<KalturaShortLink>{

		let shortLink: KalturaShortLink = new KalturaShortLink();
		shortLink.systemName = "KMC-PREVIEW";
		shortLink.fullUrl = url;

		return this._kalturaClient.request(new ShortLinkAddAction({shortLink}));
	}

    generateV2EmbedCode(config: any, isPreview = false): string | EmbedParams {
        if (isPreview) {
            let scriptUrl = null;
            let htmlContent = null;
            let embedParameters = null;
            switch (config.embedType) {
                case 'dynamic':
                    scriptUrl = `${config.serverUri}/p/${config.pid}/sp/${config.pid}00/embedIframeJs/uiconf_id/${config.uiConfId}/partner_id/${config.pid}`;
                    htmlContent = `<div id="${config.playerId}" style="width: ${config.width}; height: ${config.height};"${config.videoMeta}>${config.entryMeta}</div>`;
                    embedParameters = {targetId: config.playerId, wid: "_"+config.pid, uiconf_id: config.uiConfId, flashvars: JSON.parse(config.flashVars), cache_st: config.cacheSt, entry_id: config.entryId};
                    break;
                case 'iframe':
                    const iframeEntryId = config.entryId.length ? `&entry_id=${config.entryId}` : '';
                    htmlContent = `<iframe id="${config.playerId}" src="${config.serverUri}/p/${config.pid}/sp/${config.pid}00/embedIframeJs/uiconf_id/${config.uiConfId}/partner_id/${config.pid}?iframeembed=true&playerId=${config.playerId}${iframeEntryId}${config.flashVarsUrl}" width="${config.width}" height="${config.height}" allowfullscreen webkitallowfullscreen mozAllowFullScreen allow="autoplay *; fullscreen *; encrypted-media *" frameborder="0"${config.videoMeta}>${config.entryMeta}</iframe>`
                    break;
                case 'auto':
                    const autoEntryId = config.entryId.length ? `&entry_id=${config.entryId}` : '';
                    scriptUrl = `${config.serverUri}/p/${config.pid}/sp/${config.pid}100/embedIframeJs/uiconf_id/${config.uiConfId}/partner_id/${config.pid}?autoembed=true${autoEntryId}&playerId=${config.playerId}&cache_st=${config.cacheSt}&width=${config.width}&height=${config.height}${config.flashVarsUrl}`;
                    if (config.includeSeoMetadata) {
                        htmlContent = `<div id="${config.playerId}" style="width: ${config.width}; height: ${config.height};"${config.videoMeta}>${config.entryMeta}</div>`;
                    }
                    break;
                case 'thumb':
                    scriptUrl = `${config.serverUri}/p/${config.pid}/sp/${config.pid}00/embedIframeJs/uiconf_id/${config.uiConfId}/partner_id/${config.pid}`;
                    htmlContent = `<div id="${config.playerId}" style="width: ${config.width}; height: ${config.height};"${config.videoMeta}>${config.entryMeta}</div>`;
                    embedParameters = {targetId: config.playerId, wid: "_"+config.pid, uiconf_id: config.uiConfId, flashvars: JSON.parse(config.flashVars), cache_st: config.cacheSt, entry_id: config.entryId};
                    break;
            }
            return {
                playerVersion: 2,
                embedType: config.embedType,
                scriptUrl,
                htmlContent,
                embedParameters
            }
        } else {
            let code = '';
            switch (config.embedType) {
                case 'dynamic':
                    const dynamicEntryId = !config.entryId.length ? '' : `,
  "entry_id": "${config.entryId}"`;
                    code = `<script src="${config.serverUri}/p/${config.pid}/sp/${config.pid}00/embedIframeJs/uiconf_id/${config.uiConfId}/partner_id/${config.pid}"></script>
<div id="${config.playerId}" style="width: ${config.width}; height: ${config.height};"${config.videoMeta}>${config.entryMeta}</div>
<script>
kWidget.embed({
  "targetId": "${config.playerId}",
  "wid": "_${config.pid}",
  "uiconf_id": ${config.uiConfId},
  "flashvars": ${config.flashVars},
  "cache_st": ${config.cacheSt}${dynamicEntryId}
});
</script>`
                    break;
                case 'iframe':
                    const iframeEntryId = config.entryId.length ? `&entry_id=${config.entryId}` : '';
                    const titleAttr = config.entryTitle ? `title="${escapeHtml(config.entryTitle)}"` : '';
                    code = `<iframe id="${config.playerId}" src="${config.serverUri}/p/${config.pid}/sp/${config.pid}00/embedIframeJs/uiconf_id/${config.uiConfId}/partner_id/${config.pid}?iframeembed=true&playerId=${config.playerId}${iframeEntryId}${config.flashVarsUrl}" width="${config.width}" height="${config.height}" allowfullscreen webkitallowfullscreen mozAllowFullScreen allow="autoplay *; fullscreen *; encrypted-media *" frameborder="0"${config.videoMeta} ${titleAttr}>${config.entryMeta}</iframe>`
                    break;
                case 'auto':
                    const autoEntryId = config.entryId.length ? `&entry_id=${config.entryId}` : '';
                    code = `<script src="${config.serverUri}/p/${config.pid}/sp/${config.pid}100/embedIframeJs/uiconf_id/${config.uiConfId}/partner_id/${config.pid}?autoembed=true${autoEntryId}&playerId=${config.playerId}&cache_st=${config.cacheSt}&width=${config.width}&height=${config.height}${config.flashVarsUrl}"></script>`
                    if (config.includeSeoMetadata) {
                        code = `<div id="${config.playerId}" style="width: ${config.width}; height: ${config.height};"${config.videoMeta}>${config.entryMeta}</div>
` + code;
                    }
                    break;
                case 'thumb':
                    code = `<script src="${config.serverUri}/p/${config.pid}/sp/${config.pid}00/embedIframeJs/uiconf_id/${config.uiConfId}/partner_id/${config.pid}"></script>
<div id="${config.playerId}" style="width: ${config.width}; height: ${config.height};"${config.videoMeta}>${config.entryMeta}</div>
<script>
kWidget.thumbEmbed({
  "targetId": "${config.playerId}",
  "wid": "_${config.pid}",
  "uiconf_id": ${config.uiConfId},
  "flashvars": ${config.flashVars},
  "cache_st": ${config.cacheSt},
  "entry_id": "${config.entryId}"
});
</script>`;
                    break;
            }
            return code;
        }
    }

	generateV3EmbedCode(config: any, isPreview: boolean, poster = ''): string | EmbedParams {
        const rnd = Math.floor(Math.random() * 1000000000);
        // interactive video paths: have the server set up the iframe player using PathKalturaPlayer
        const pathIframeType = config.isPath ? '&iframeEmbedType=rapt' : '';
        if (isPreview) {
            let scriptUrl = null;
            let htmlContent = null;
            let embedParameters = null;
            switch (config.embedType) {
                case 'dynamic':
                case 'thumb':
                    scriptUrl = `${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}`;
                    htmlContent = `<div id="kaltura_player_${rnd}" style="width: ${config.width};height: ${config.height}"></div>`;
                    embedParameters = {targetId: `kaltura_player_${rnd}`, partnerId: config.pid, uiconf_id: config.uiConfId, entry_id: config.entryId, poster, playerConfig: config.playerConfig};
                    break;
                case 'iframe':
                    htmlContent = config.isPlaylist ? `<iframe type="text/javascript" src='${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}?iframeembed=true&playlist_id=${config.entryId}${pathIframeType}${config.playerConfig}' style="width: ${config.width}; height: ${config.height}" allowfullscreen webkitallowfullscreen mozAllowFullScreen allow="autoplay *; fullscreen *; encrypted-media *" frameborder="0"></iframe>` :
                        `<iframe type="text/javascript" src='${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}?iframeembed=true&entry_id=${config.entryId}${config.playerConfig}' style="width: ${config.width}; height: ${config.height}" allowfullscreen webkitallowfullscreen mozAllowFullScreen allow="autoplay *; fullscreen *; encrypted-media *" frameborder="0"></iframe>`;
                    break;
                case 'auto':
                    scriptUrl = config.isPlaylist ? `${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}?autoembed=true&targetId=kaltura_player_${rnd}&playlist_id=${config.entryId}${config.playerConfig}` :
                        `${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}?autoembed=true&targetId=kaltura_player_${rnd}&entry_id=${config.entryId}${config.playerConfig}`;
                    htmlContent = `<div id="kaltura_player_${rnd}" style="width: ${config.width};height: ${config.height}"></div>`;
                    break;
            }
            return {
                playerVersion: 7,
                embedType: config.embedType,
                isPlaylist: config.isPlaylist,
                isPath: config.isPath,
                scriptUrl,
                htmlContent,
                embedParameters
            }
        } else {
            let code = '';
            switch (config.embedType) {
                case 'dynamic':
                    const widgetCode = config.widgetId ? `,
                          widgetId: "${config.widgetId}"` : '';
                    if (config.isPath) {
                        code = `<div id="kaltura_player_${rnd}" style="width: ${config.width};height: ${config.height}"></div>
                    <script type="text/javascript" src="${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}"></script>
                    <script type="text/javascript">
                    try {
                      var kalturaPlayer = PathKalturaPlayer.setup({
                        targetId: "kaltura_player_${rnd}",
                        provider: {
                          partnerId: ${config.pid},
                          uiConfId: ${config.uiConfId}${widgetCode}
                        }
                      });
                      kalturaPlayer.loadMedia({playlistId: '${config.entryId}'});
                    } catch (e) {
                      console.error(e.message)
                    }
                  </script>`;
                        break;
                    }
                    code = config.isPlaylist ? `<div id="kaltura_player_${rnd}" style="width: ${config.width};height: ${config.height}"></div>
                    <script type="text/javascript" src="${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}"></script>
                    <script type="text/javascript">
                    try {
                      var kalturaPlayer = KalturaPlayer.setup({
                        targetId: "kaltura_player_${rnd}",
                        entryTitle: ${toJsString(config.entryTitle)},
                        provider: {
                          partnerId: ${config.pid},
                          uiConfId: ${config.uiConfId}${widgetCode}
                        }
                      });
                      kalturaPlayer.loadPlaylist({playlistId: '${config.entryId}'});
                    } catch (e) {
                      console.error(e.message)
                    }
                  </script>`:
                    `<div id="kaltura_player_${rnd}" style="width: ${config.width};height: ${config.height}"></div>
                    <script type="text/javascript" src="${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}"></script>
                    <script type="text/javascript">
                    try {
                      var kalturaPlayer = KalturaPlayer.setup({
                        targetId: "kaltura_player_${rnd}",
                        entryTitle: ${toJsString(config.entryTitle)},
                        provider: {
                          partnerId: ${config.pid},
                          uiConfId: ${config.uiConfId}${widgetCode}
                        }
                      });
                      kalturaPlayer.loadMedia({entryId: '${config.entryId}'});
                    } catch (e) {
                      console.error(e.message)
                    }
                  </script>`;
                    break;
                case 'thumb':
                    const thumbWidgetCode = config.widgetId ? `,
                              widgetId: "${config.widgetId}"` : '';
                    code = config.isPlaylist ? `<div id="kaltura_player_${rnd}" style="width: ${config.width};height: ${config.height}"></div>
                    <script type="text/javascript" src="${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}"></script>
                    <script src="https://static.kaltura.com/content/static/player-scripts/thumbnail-embed.js"></script>
                    <script type="text/javascript">
                    try {
                      __thumbnailEmbed({
                        config:  {
                            provider: {
                              partnerId: ${config.pid},
                              uiConfId: ${config.uiConfId}${thumbWidgetCode}
                            },
                            targetId: "kaltura_player_${rnd}",
                            entryTitle: ${toJsString(config.entryTitle)},
                        },
                        mediaInfo: {playlistId: '${config.entryId}'}
                      });
                    } catch (e) {
                      console.error(e.message)
                    }
                  </script>` : `<div id="kaltura_player_${rnd}" style="width: ${config.width};height: ${config.height}"></div>
                    <script type="text/javascript" src="${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}"></script>
                    <script src="https://static.kaltura.com/content/static/player-scripts/thumbnail-embed.js"></script>
                    <script type="text/javascript">
                    try {
                      __thumbnailEmbed({
                        config:  {
                            provider: {
                              partnerId: ${config.pid},
                              uiConfId: ${config.uiConfId}${thumbWidgetCode}
                            },
                            targetId: "kaltura_player_${rnd}",
                            entryTitle: ${toJsString(config.entryTitle)},
                        },
                        mediaInfo: {entryId: '${config.entryId}'}
                      });
                    } catch (e) {
                      console.error(e.message)
                    }
                  </script>`;
                    break;
                case 'iframe':
                    const titleAttr = config.entryTitle ? `title="${escapeHtml(config.entryTitle)}"` : '';
                    const iframeWidget = config.widgetId ? `&config[provider]={"widgetId":"${config.widgetId}"}` : '';
                    code = config.isPlaylist ? `<iframe type="text/javascript" src='${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}?iframeembed=true&playlist_id=${config.entryId}${pathIframeType}${iframeWidget}${config.playerConfig}' style="width: ${config.width}; height: ${config.height}" allowfullscreen webkitallowfullscreen mozAllowFullScreen allow="autoplay *; fullscreen *; encrypted-media *" frameborder="0" ${titleAttr}></iframe>` :
                        `<iframe type="text/javascript" src='${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}?iframeembed=true&entry_id=${config.entryId}${iframeWidget}${config.playerConfig}' style="width: ${config.width}; height: ${config.height}" allowfullscreen webkitallowfullscreen mozAllowFullScreen allow="autoplay *; fullscreen *; encrypted-media *" frameborder="0" ${titleAttr}></iframe>`;
                    break;
                case 'auto':
                    const autoWidget = config.widgetId ? `&config[provider]={"widgetId":"${config.widgetId}"}` : '';
                    code = config.isPlaylist ? `<div id="kaltura_player_${rnd}" style="width: ${config.width};height: ${config.height}"></div>
<script type="text/javascript" src='${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}?autoembed=true&targetId=kaltura_player_${rnd}&playlist_id=${config.entryId}${autoWidget}${config.playerConfig}'></script>` :
                        `<div id="kaltura_player_${rnd}" style="width: ${config.width};height: ${config.height}"></div>
<script type="text/javascript" src='${config.serverUri}/p/${config.pid}/embedPlaykitJs/uiconf_id/${config.uiConfId}?autoembed=true&targetId=kaltura_player_${rnd}&entry_id=${config.entryId}${autoWidget}${config.playerConfig}'></script>`
                    break;
                default:
                    break;
            }
            return code;
        }
    }

}


import { Component, OnInit, AfterViewInit, OnDestroy, Input, Output, ViewChild, EventEmitter, ElementRef } from '@angular/core';
import { FormBuilder, FormGroup } from "@angular/forms";

import { AppLocalization } from '@kaltura-ng/mc-shared';
import { AreaBlockerMessage } from '@kaltura-ng/kaltura-ui';
import {AppAnalytics, AppAuthentication, BrowserService, ButtonType} from 'app-shared/kmc-shell';
import { subApplicationsConfig } from 'config/sub-applications';
import { PreviewEmbedService, EmbedConfig, EmbedParams, escapeHtml } from './preview-and-embed.service';

import {KalturaPlaylist, KalturaPlaylistType, KalturaUiConfObjType, KalturaWidget} from 'kaltura-ngx-client';
import { KalturaMediaEntry } from 'kaltura-ngx-client';
import { KalturaUiConfListResponse } from 'kaltura-ngx-client';
import { KalturaUiConf } from 'kaltura-ngx-client';
import { KalturaShortLink } from 'kaltura-ngx-client';
import { KalturaSourceType } from 'kaltura-ngx-client';
import { serverConfig, buildCDNUrl } from 'config/server';
import { KMCPermissions, KMCPermissionsService } from 'app-shared/kmc-shared/kmc-permissions';
import { cancelOnDestroy, tag } from '@kaltura-ng/kaltura-common';

export type PlayerUIConf = {
    version: number,
    uiConf: KalturaUiConf
}

@Component({
  selector: 'kPreviewEmbedDetails',
  templateUrl: './preview-embed.component.html',
  styleUrls: ['./preview-embed.component.scss'],
  providers: [ PreviewEmbedService ]
})
export class PreviewEmbedDetailsComponent implements OnInit, AfterViewInit, OnDestroy {

  @Output() closePopup = new EventEmitter();

  @Input() media: KalturaPlaylist | KalturaMediaEntry;

  @ViewChild('previewIframe') previewIframe: ElementRef;

  public _isBusy = false;
  public _blockerMessage: AreaBlockerMessage = null;

  public _players: { label: string, value: PlayerUIConf }[] = [];
  public _playersSortBy: 'name' | 'version' | 'createdAt' | 'updatedAt' = 'updatedAt';
  public _embedTypes: { label: string, value: string }[] = [];

  public _generatedCode: string | EmbedParams = "";
  public _generatedPreviewCode: string | EmbedParams = "";
  public _shortLink = "";
  public _showShortLink = true;
  public _showEmbedParams = true;
  public _showAdvanced = false;
  public _title: string;
  public _embedTypesHelpExists = !!serverConfig.externalLinks.previewAndEmbed && !!serverConfig.externalLinks.previewAndEmbed.embedTypes;
  public _deliveryProtocolsHelpExists = !!serverConfig.externalLinks.previewAndEmbed && !!serverConfig.externalLinks.previewAndEmbed.deliveryProtocols;

  public _previewForm: FormGroup;
  public _selectedPlayerVersion = 2;
  public _showPlayer = true;
  private _previewLink = null;
  public renderPlayer = null;
  public _isAudioPlayer = false;
  public _isReelsPlayer = false;
  public _showResponsive = true;
  public _showDee = true;
  public _widgetId = null;
  public _isPath = false; // interactive video path (RAPT) playlist
  private formInitialized = false;

  public get _showEmberCode(): boolean {
    const showForPlaylist = this.media instanceof KalturaPlaylist && this._permissionsService.hasPermission(KMCPermissions.PLAYLIST_EMBED_CODE);
    const showForEntry = this.media instanceof KalturaMediaEntry && this._permissionsService.hasPermission(KMCPermissions.CONTENT_MANAGE_EMBED_CODE);
    return showForEntry || showForPlaylist;
  }

  constructor(private _previewEmbedService: PreviewEmbedService,
              private _appAuthentication: AppAuthentication,
              private _appLocalization: AppLocalization,
              private _analytics: AppAnalytics,
              private _browserService: BrowserService,
              private _permissionsService: KMCPermissionsService,
              private _fb: FormBuilder) {
  }

  ngOnInit(){
    this._playersSortBy = this._browserService.getFromLocalStorage('previewEmbed.sortBy') || 'updatedAt';
    if (this.media instanceof KalturaPlaylist) {
        const isRapt = (this.media.adminTags || '').split(',').indexOf('raptentry') > -1;
        this._isPath = this.media.playlistType === KalturaPlaylistType.path || isRapt;
    }
    // the preview page loads playlists as a sequential playlist, which doesn't support interactive video paths
    this._showShortLink = !this._isPath && !this._permissionsService.hasPermission(KMCPermissions.FEATURE_DISABLE_PREVIEW_PAGE);
    this.listPlayers();
    this.createWidgetId();
    this.createForm();
    this._title = this._showEmberCode
      ? this._appLocalization.get('applications.embed.previewShare')
      : this._appLocalization.get('applications.embed.previewInPlayer');

    this.renderPlayer = (e) => {
        if (!e.data) {
            return;
        }
        if (e.origin === window.location.origin && e.data.messageType === 'init') {
            this.previewIframe.nativeElement.contentWindow.postMessage({ 'messageType': 'embed', embedParams: this._generatedPreviewCode }, window.location.origin);
        }
    }
  }

  private registerToFormValueChanges(): void {
      this._previewForm.valueChanges.pipe(cancelOnDestroy(this)).subscribe((form) => {
          if (this._previewForm.controls['selectedPlayer'].value) {
              this._browserService.setInLocalStorage('previewEmbed.embedType', this._previewForm.controls['selectedEmbedType'].value);
              this._browserService.setInLocalStorage('previewEmbed.seo', this._previewForm.controls['seo'].value);
              this._browserService.setInLocalStorage('previewEmbed.secured', this._previewForm.controls['secured'].value);
              this._browserService.setInLocalStorage('previewEmbed.responsive', this._previewForm.controls['responsive'].value);
              this._browserService.setInLocalStorage('previewEmbed.dee', this._previewForm.controls['dee'].value);
              if (form && form.selectedPlayer) {
                  this._selectedPlayerVersion = form.selectedPlayer.version;
              }
              this._isAudioPlayer = this._previewForm.controls['selectedPlayer'].value.uiConf.objType === KalturaUiConfObjType.sap;
              this._isReelsPlayer = this._previewForm.controls['selectedPlayer'].value.uiConf.objType === KalturaUiConfObjType.reels;
              this.setEmbedTypes();
              if (this._selectedPlayerVersion === 2) {
                  this._showDee = false;
                  this._generatedCode = this.generateCode(false);
                  this._generatedPreviewCode = this.generateCode(true);
                  this._showResponsive = this._previewForm.controls['selectedEmbedType'].value !== 'auto';
                  // set responsive value to false if not supported
                  if (!this._showResponsive && this._previewForm.controls['responsive'].value === true) {
                      this._previewForm.patchValue({
                          responsive: false
                      });
                  }
                  this.createPreviewLink();
              } else {
                  this._showDee = true;
                  this._showResponsive = true; // responsive is always on for V3 players
                  this._generatedCode = this.generateV3code(false);
                  this._generatedPreviewCode = this.generateV3code(true);
                  this.createPreviewLink();
              }
              this._showPlayer = false; // remove iframe from DOM to invoke refresh
              setTimeout(() => {        // use a timeout to ivoke iframe content refresh
                  this._showPlayer = true;
                  this.showPreview();
              }, 0);
          }
      });
  }

  ngAfterViewInit(){
      this.registerToFormValueChanges();
      this.formInitialized = true;
  }

  private createWidgetId(): void {
      const entryId = this.media.id;
      const pid = this._appAuthentication.appUser.partnerId;
      this._previewEmbedService.generateWidget(entryId, pid).pipe(cancelOnDestroy(this)).subscribe(
            (widget: KalturaWidget) => {
                this._widgetId = widget.id;
                if (this.formInitialized) {
                    this._previewForm.updateValueAndValidity({onlySelf: false, emitEvent: true}); // force form value update to include dee option
                }
            },
            error => {
                this._widgetId = '';
            }
        );
  }

  private listPlayers(){

    const isPlaylist = this.media instanceof KalturaPlaylist;
    this._isBusy = true;
    this._blockerMessage = null;

    this._previewEmbedService.listPlayers(isPlaylist, this._isPath).pipe(cancelOnDestroy(this)).subscribe(
        (res: KalturaUiConfListResponse) => {
          // create players array from returned UICong list. Remove V1 players. Include V3 players (no html5Url, special tag)
          res.objects.filter( (uiConf) => {
              let showPlayer = true;
              if (uiConf.html5Url){
                  showPlayer = uiConf.html5Url.indexOf('html5lib/v1') === -1; // filter out V1 players
              } else {
                  showPlayer = uiConf.tags.indexOf('kalturaPlayerJs') > -1 && this._permissionsService.hasPermission(KMCPermissions.FEATURE_V3_STUDIO_PERMISSION); // show V3 players if user has permissions
              }
              // filter out by tags
              if (uiConf.tags && uiConf.tags.length){
                  const tags = uiConf.tags.split(',');
                  if (tags.indexOf('ott') > -1) {
                      showPlayer = false;
                  }
                  // interactive video paths: exclude carousel playlist players
                  if (this._isPath && tags.indexOf('playlist') > -1) {
                      showPlayer = false;
                  }
              }
              // interactive video paths: v7 video players only (no v2, audio or reels players)
              // and only players bundled with the rapt plugin, which provides PathKalturaPlayer
              if (this._isPath) {
                  const isAudioOrReels = uiConf.objType === KalturaUiConfObjType.sap || uiConf.objType === KalturaUiConfObjType.reels;
                  if (uiConf.html5Url || isAudioOrReels || !this.hasRaptPlugin(uiConf)) {
                      showPlayer = false;
                  }
              }
              return showPlayer;
          }).forEach(uiConf => {
              const version = uiConf.tags.indexOf('kalturaPlayerJs') > -1 ? 3 : 2;
              const playerUIConf: PlayerUIConf = { uiConf, version }
            this._players.push({label: uiConf.name, value: playerUIConf});
          });

          this.sortPlayers(this._playersSortBy);

          // select first player
          if (this._players.length > 0) {
            this._previewForm.patchValue({
              selectedPlayer: this._players[0].value
            });
          }else{
            this._blockerMessage = new AreaBlockerMessage(
                {
                  message: isPlaylist ? this._appLocalization.get("applications.embed.playersErrorPlaylist") : this._appLocalization.get("applications.embed.playersErrorVideo"),
                  buttons: [
                    {
                      label: this._appLocalization.get('app.common.ok'),
                      action: () => {
                        this._blockerMessage = null;
                      }
                    }
                  ]
                }
            );
          }

          this._isBusy = false;
        },
        error => {
          this._isBusy = false;

          this._blockerMessage = new AreaBlockerMessage(
              {
                message: error.message,
                buttons: [
                  {
                    label: this._appLocalization.get('app.common.retry'),
                    action: () => {
                      this.listPlayers();
                    }
                  },
                  {
                    label: this._appLocalization.get('app.common.cancel'),
                    action: () => {
                      this._blockerMessage = null;
                    }
                  }
                ]
              }
          );
        }
    );
  }

  // the player bundle is built from the versions in confVars: {"versions": {...}} or a flat {...} in older players
  private hasRaptPlugin(uiConf: KalturaUiConf): boolean {
      try {
          const confVars = JSON.parse(uiConf.confVars || '{}') || {};
          const versions = confVars.versions || confVars;
          return !!(versions['playkit-rapt'] || versions['rapt']);
      } catch (e) {
          return false;
      }
  }

  private sortPlayers(sortBy){
    this._players.sort((a,b)=>{
      let val1 = sortBy === 'version' ? a.value.version : a.value.uiConf[sortBy];
      let val2 = sortBy === 'version' ? b.value.version : b.value.uiConf[sortBy];
      if (sortBy === "name" && typeof val1 === "string" && typeof val2 === "string"){
        val1 = val1.toLowerCase();
        val2 = val2.toLowerCase();
      }
      if (val1 < val2)
        return 1;
      if (val1 > val2)
        return -1;
      return 0;
    });
    // refresh dropdown by refrshing the array
    this._players = this._players.slice(0);
  }

  private createForm():void{
    const seo: boolean | null = this._browserService.getFromLocalStorage('previewEmbed.seo');
    const secured: boolean | null = true;
    const responsive: boolean | null = this._browserService.getFromLocalStorage('previewEmbed.responsive');
    const dee: boolean | null = this._browserService.getFromLocalStorage('previewEmbed.dee');
    this._previewForm = this._fb.group({
      selectedPlayer: null,
      selectedEmbedType: this._browserService.getFromLocalStorage('previewEmbed.embedType') || subApplicationsConfig.previewAndEmbedApp.embedType,
      seo: seo !== null ? seo : subApplicationsConfig.previewAndEmbedApp.includeSeoMetadata,
      secured: secured !== null ? secured : subApplicationsConfig.previewAndEmbedApp.secureEmbed,
      responsive: responsive !== null ? responsive : subApplicationsConfig.previewAndEmbedApp.responsive,
      dee: dee !== null ? dee : subApplicationsConfig.previewAndEmbedApp.dee
    });
  }

  private setEmbedTypes():void{
    this._embedTypes = [];
    const selectedEmbedType = this._previewForm.controls['selectedEmbedType'].value;
    this._embedTypes.push({"label": this._appLocalization.get("applications.embed.embedDynamic"), "value": "dynamic"});
    this._embedTypes.push({"label": this._appLocalization.get("applications.embed.embedIframe"), "value": "iframe"});
    if (this._isPath) {
      // interactive video paths support dynamic and iframe embed only
      if (selectedEmbedType !== 'dynamic' && selectedEmbedType !== 'iframe') {
        this._previewForm.patchValue({
          selectedEmbedType: 'dynamic'
        });
      }
      return;
    }
    this._embedTypes.push({"label": this._appLocalization.get("applications.embed.embedAuto"), "value": "auto"});
    if (!this._isAudioPlayer) {
      this._embedTypes.push({"label": this._appLocalization.get("applications.embed.embedThumb"), "value": "thumb"}); // no thumb embed for playlists and v3 players
    }
    if (this._isAudioPlayer && selectedEmbedType === 'thumb') {
        this._previewForm.patchValue({
            selectedEmbedType: 'dynamic'
        });
    }
  }

  /* V3 specific code starts here */

  private generateV3code(isPreview: boolean): string | EmbedParams {
      const uiConf = this._previewForm.controls['selectedPlayer'].value.uiConf;
      const embedType = this._previewForm.get('selectedEmbedType').value;
      const ks = this._appAuthentication.appUser.ks;
      let embedConfig: EmbedConfig = {
          embedType,
          ks,
          entryId: this.media.id,
          entryTitle: this.media.name,
          uiConfId: uiConf.id,
          width: this._previewForm.controls['responsive'].value === true ? '100%' : uiConf.width + 'px',
          height: this._previewForm.controls['responsive'].value === true ? '100%' : uiConf.height + 'px',
          pid: this._appAuthentication.appUser.partnerId,
          serverUri: '',
          playerConfig: '',
          isPlaylist: this.media instanceof KalturaPlaylist,
          isPath: this._isPath
      }
      if (this._previewForm.controls['dee'].value === true && this._widgetId) {
          embedConfig.widgetId = this._widgetId;
      }
      let config = '';
      let poster = '';
      let serverUri = this._previewForm.controls['secured'].value ?  serverConfig.cdnServers.securedServerUri : serverConfig.cdnServers.serverUri;
      if (isPreview){
          // build CDN URL according to current protocol
          serverUri = buildCDNUrl('');
          // pass ks to player for preview only
          switch (embedType) {
              case 'dynamic':
              case 'thumb':
                  config = `{"ks": "${ks}"}`;
                  // force thumbnail download using ks if needed
                  if (this._appAuthentication.appUser.partnerInfo.loadThumbnailWithKs) {
                      poster = `${this.media.thumbnailUrl}/width/${uiConf.width}/ks/${this._appAuthentication.appUser.ks}`;
                  }
                  break;
              case 'iframe':
                  config = `&config[provider]={"ks":"${ks}"}&config[plugins]={"kava":{"disable":true}}`;
                  // force thumbnail download using ks if needed
                  if (this._appAuthentication.appUser.partnerInfo.loadThumbnailWithKs) {
                      config += `&config[sources]={"poster": "${this.media.thumbnailUrl}/width/${uiConf.width}/ks/${this._appAuthentication.appUser.ks}"}`;
                  }
                  break;
              case 'auto':
                  config = `&ks=${ks}`;
                  break;
          }
      }
      embedConfig.serverUri = serverUri;
      embedConfig.playerConfig = config;

      return this._previewEmbedService.generateV3EmbedCode(embedConfig, isPreview, poster);
  }

  /* V3 specific code ends here */

  private generateCode(isPreview = false): string | EmbedParams{
    this._previewLink = null;
    this._shortLink = "";
    const cacheStr = Math.floor(new Date().getTime() / 1000) + (15 * 60); // start caching in 15 minutes
    const isSecured = this._previewForm.controls['secured'].value === true;
    const baseCdnUrl = serverConfig.cdnServers.serverUri.replace("http://","");
    const securedCdnUrl = serverConfig.cdnServers.securedServerUri.replace("https://","");
    const includeSeoMetadata = this._previewForm.controls['seo'].value === true;
    const videoMeta = includeSeoMetadata ? ' itemprop="video" itemscope itemtype="http://schema.org/VideoObject"' : '';
    const flashVars = this.getEmbedFlashVars(isPreview);
      const params = {
      serverUri: isSecured && !isPreview ? this.getProtocol(isPreview) + '://' + securedCdnUrl : this.getProtocol(isPreview) + '://' + baseCdnUrl,
      embedType: this._previewForm.controls['selectedEmbedType'].value,
      uiConfId: this._previewForm.controls['selectedPlayer'].value.uiConf.id,
      width: this._previewForm.controls['responsive'].value === true ? '100%' : this._previewForm.controls['selectedPlayer'].value.uiConf.width + 'px',
      height: this._previewForm.controls['responsive'].value === true ? '100%' : this._previewForm.controls['selectedPlayer'].value.uiConf.height + 'px',
      entryMeta: includeSeoMetadata ? this.getMediaMetadata() : '',
      videoMeta: videoMeta,
      playerId: 'kaltura_player_' + cacheStr,
      entryId: this.media instanceof KalturaPlaylist ? '' : this.media.id,
      entryTitle: this.media.name,
      pid: this._appAuthentication.appUser.partnerId,
      cacheSt: cacheStr,
      includeSeoMetadata: this._previewForm.controls['seo'].value,
      flashVars: JSON.stringify(flashVars, null, 2),
      flashVarsUrl: this.flashVarsToUrl(flashVars).length ? '&' + this.flashVarsToUrl(flashVars) : ''
    };
    return this._previewEmbedService.generateV2EmbedCode(params, isPreview);
  }

  private getProtocol(isPreview: boolean){
    // if used for preview player - use host protocol
    if (isPreview){
      return location.protocol.substring(0, location.protocol.length - 1);
    }else{
      return this._previewForm.controls['secured'].value ? 'https' : 'http';
    }
  }

  private getMediaMetadata(): string {
      const name = escapeHtml(this.media.name);
      const description = escapeHtml(this.media.description);
      return `
                              <span itemprop="name" content="${name}"></span>
                          <span itemprop="description" content="${description}"></span>
                          <span itemprop="duration" content="${escapeHtml(this.media.duration)}"></span>
                          <span itemprop="thumbnailUrl" content="${escapeHtml(this.media.thumbnailUrl)}"></span>
                          <span itemprop="uploadDate" content="${this.media.createdAt.toISOString()}"></span>
                          <span itemprop="width" content="${this._previewForm.controls['selectedPlayer'].value.uiConf.width}"></span>
                          <span itemprop="height" content="${this._previewForm.controls['selectedPlayer'].value.uiConf.height}"></span>
                              `;
  }

  private getEmbedFlashVars(isPreview: boolean): any{
    const uiConf = this._previewForm.controls['selectedPlayer'].value.uiConf;
    let flashVars =  {};
    try {
      if (isPreview) {
        flashVars['ks'] = this._appAuthentication.appUser.ks;
        // force thumbnail download using ks if needed
        if (this._appAuthentication.appUser.partnerInfo.loadThumbnailWithKs) {
          flashVars['thumbnailUrl'] = `${this.media.thumbnailUrl}/width/${uiConf.width}/ks/${this._appAuthentication.appUser.ks}`;
        }
        if (this.media instanceof KalturaMediaEntry) {
          const sourceType = this.media.sourceType.toString();
          const isLive = (sourceType === KalturaSourceType.liveStream.toString() ||
          sourceType === KalturaSourceType.akamaiLive.toString() ||
          sourceType === KalturaSourceType.akamaiUniversalLive.toString() ||
          sourceType === KalturaSourceType.manualLiveStream.toString());
          if (isLive) {
            flashVars['disableEntryRedirect'] = true;
          }
        }
        flashVars['liveAnalytics'] = {
          "plugin": "false",                // prevent loading the liveAnalytics plugin in v2 players
          "relativeTo": "PlayerHolder",     // required to prevent v1 players from getting stuck
          "position": "after",              // required to prevent v1 players from getting stuck
          "loadingPolicy": "onDemand"       // prevent v1 players from trying to load this plugin
        };
        flashVars['kAnalony'] = {
            "plugin": "false",                // prevent loading the kAnalony plugin in v2 players
        };
      }
      if (this.media instanceof KalturaPlaylist) {
        flashVars['playlistAPI.kpl0Id'] = this.media.id;
      }
    } catch (e) {
      console.error("Preview & Embed::Error getting Flashvars: " + e.message);
      flashVars =  {};
    }
    return flashVars;
  }

  private flashVarsToUrl(flashVarsObject: any): string{
      let
          params = '',
          index = 0;
      for( let i in flashVarsObject ){
        var curVal = typeof flashVarsObject[i] == 'object'? JSON.stringify( flashVarsObject[i] ): flashVarsObject[i];

        if (index !== 0) {
            params += '&';
        }

        params+= 'flashvars[' + encodeURIComponent( i ) + ']=' + encodeURIComponent(curVal);

        index++;
      }
      return params;
  }

  private createPreviewLink():void{
      if (this._previewForm.controls['secured'].value === false || this._isPath) {
          return;
      }
      let url = '';
      try {
        url = this.getProtocol(false) + '://' + serverConfig.kalturaServer.uri + '/index.php/extwidget/preview';
        url += '/partner_id/' + this._appAuthentication.appUser.partnerId;
        url += '/uiconf_id/' + this._previewForm.controls['selectedPlayer'].value.uiConf.id;
        if (this.media instanceof KalturaMediaEntry) {
          url += '/entry_id/' + this.media.id;
        } else if (this.media instanceof KalturaPlaylist && this._selectedPlayerVersion === 3) {
          url += '/playlist_id/' + this.media.id;
        }
        url += '/embed/' + this._previewForm.controls['selectedEmbedType'].value;
        if (this._selectedPlayerVersion === 2 ) {
            url += '?' + this.flashVarsToUrl(this.getEmbedFlashVars(false));
        }
        this._previewLink = url;
      } catch (e){
        console.log("could not generate valid URL for short link generation");
      }

      // create short link
      this._previewEmbedService.generateShortLink(url).pipe(cancelOnDestroy(this)).subscribe(
          (res: KalturaShortLink) => {
            this._shortLink = 'http://' + serverConfig.kalturaServer.uri + '/tiny/' + res.id;
          },
          error => {
            console.log("could not generate short link for preview");
          }
      );
  }

  private showPreview(){
      setTimeout(() => { // use a timeout to allow the iframe to render before accessing its native element
          window.addEventListener('message', this.renderPlayer);
          const uri = serverConfig.externalApps.playerWrapper ? serverConfig.externalApps.playerWrapper.uri : '/public/playerWrapper.html';
          this.previewIframe.nativeElement.src = uri;
      }, 100);
  }

  public copyEmbedCode(el):void{
    const isPlaylist = this.media instanceof KalturaPlaylist;
    this._analytics.trackButtonClickEvent(ButtonType.Share, isPlaylist ? 'Copy_Embed_Code_playlist' : 'Copy_Embed_Code', this._selectedPlayerVersion === 2 ? 'v2' : 'v7', this._previewForm.controls['selectedEmbedType'].value);
    this._browserService.copyElementToClipboard(el);
    this._browserService.showToastMessage({severity: 'success', detail: this._appLocalization.get('app.common.copySuccess')});
  }

  public toggleEmbedParams():void{
    this._showEmbedParams = !this._showEmbedParams;
  }

  public toggleAdvanced():void{
    this._showAdvanced = !this._showAdvanced;
  }

  public updatePlayersSort(sortBy: string):void{
    this._browserService.setInLocalStorage('previewEmbed.sortBy', sortBy);
    this.sortPlayers(sortBy);
  }

  public openLink(link: 'embedTypes' | 'deliveryProtocols'): void {
    switch (link) {
        case 'embedTypes':
            this._browserService.openLink(serverConfig.externalLinks.previewAndEmbed.embedTypes);
            break;
        case 'deliveryProtocols':
            this._browserService.openLink(serverConfig.externalLinks.previewAndEmbed.deliveryProtocols);
            break;
    }
  }

  public close(): void{
    window.removeEventListener('message', this.renderPlayer);
    this.closePopup.emit();
  }

  ngOnDestroy(){}

}

import { css, nothing, PropertyValues, unsafeCSS } from 'lit';
import { html, unsafeStatic } from 'lit/static-html.js';
import { customElement } from 'lit/decorators.js';
import { classMap } from 'lit-html/directives/class-map.js';
import { Background } from '../core/colors/background';
import { Color } from '../core/colors/color';
import { AreaLightController } from '../core/area-light-controller';
import { ViewUtils } from '../core/view-utils';
import { HueLikeLightCardConfig, HueLikeLightCardEntityConfigCollection } from '../types/config';
import { Consts } from '../types/consts';
import { HaDialog } from '../types/types-hass';
import { ThemeHelper } from '../types/theme-helper';
import { SceneConfig, SceneGroup, SceneProvider } from '../types/types-config';
import { PresetConfig } from '../types/types-hue-preset';
import { HueDialogScenePresetTile } from './dialog-scene-preset-tile';
import { IdLitElement } from '../core/id-lit-element';
import { HueDialogLightTile, ILightSelectedEventDetail } from './dialog-light-tile';
import { ILightContainer } from '../types/types-interface';
import { ITileEventDetail } from './dialog-tile';
import { HueLightDetail } from './light-detail';
import { LiveUpdateSession } from '../core/live-update-session';
import { LightController } from '../core/light-controller';
import { HueHistoryStateManager, HueHistoryStep } from './history-state-manager';
import { localize } from '../localize/localize';
import { ActionHandler } from '../core/action-handler';
import { DisplayObserver } from '../core/display-observer';
import { HueDialogSceneHATile } from './dialog-scene-ha-tile';
import { horizontalScroll } from '../directives/horizontal-scroll';
import { SceneGroupRenamer } from '../core/scene-group-renamer';
import { ConsoleLogger } from '../core/console-logger';
import { HueDialogSceneGroupTile, ISceneGroupOpenEventDetail } from './dialog-scene-group-tile';

const log = new ConsoleLogger('HueDialog');

@customElement(HueDialog.ElementName)
export class HueDialog extends IdLitElement {

    /**
     * Name of this Element
     */
    public static readonly ElementName = 'hue-dialog' + Consts.ElementPostfix;

    /*
    Doc:
    https://material-components.github.io/material-components-web-catalog/#/component/dialog
    */

    private readonly _displayObserver = new DisplayObserver(() => this.updateStylesInner(false));
    private _isRendered = false;
    private _config: HueLikeLightCardConfig;
    private _entitiesConfig: HueLikeLightCardEntityConfigCollection;
    private _ctrl: AreaLightController;
    private _actionHandler: ActionHandler;
    private readonly _sliderSession: LiveUpdateSession<number>;

    // #region selectedLights

    private readonly _selectedLights = new Array<ILightContainer>();

    /**
     * @returns Whether the given light is the only selected light.
     */
    private isOnlySelectedLight(light: ILightContainer) {
        return this._selectedLights.length === 1 && this._selectedLights[0] === light;
    }

    /**
     * Will add light to collection of selected lights.
     */
    private setSelectedLights(...lights: ILightContainer[]) {
        this._selectedLights.length = 0;
        lights.forEach(l => this._selectedLights.push(l));
        this.requestUpdate('_selectedLights');
    }

    /**
     * Will remove all lights from collection of selected lights.
     */
    private clearSelectedLights() {
        this._selectedLights.length = 0;
        this.requestUpdate('_selectedLights');
    }

    private loadSelectedLights(detail: HueLightDetail) {
        const lights = detail.lightContainer?.getLights();
        if (lights) {
            this.setSelectedLights(...lights);
        }
    }

    // #endregion

    public constructor(config: HueLikeLightCardConfig, lightController: AreaLightController, actionHandler: ActionHandler) {
        super('HueDialog');

        this._config = config;
        this._entitiesConfig = config.getEntities();
        this._ctrl = lightController;
        this._actionHandler = actionHandler;
        this._sliderSession = new LiveUpdateSession<number>(config.liveUpdate, () => {
            lightController.releaseBrightnessPreview();
            this.onChangeHandler();
        }, () => lightController.liveUpdateMinInterval);
    }

    //#region Tile interactions

    // lightDetail as history step
    private _lightDetailHistoryStep: HueHistoryStep | undefined;

    private onLightSelected(ev: CustomEvent<ILightSelectedEventDetail>) {
        const hide = () => {
            this.clearSelectedLights();

            // hide detail of selected light
            this._lightDetailElement?.hide();
        };

        // only hide selector if unselected the only one last selected light
        if (ev.detail.isSelected || !this.isOnlySelectedLight(ev.detail.lightContainer!)) {
            const show = () => {
                this.setSelectedLights(ev.detail.lightContainer!);

                // scroll to selected light
                HueDialog.tileScrollTo(ev.detail.tileElement);

                // set light into detail
                if (this._lightDetailElement) {
                    this._lightDetailElement.lightContainer = ev.detail.lightContainer as LightController;
                    this._lightDetailElement.show();
                }
            };

            // to be in sync
            (ev.detail.tileElement as HueDialogLightTile).isSelected = true;

            // show with history
            this._lightDetailHistoryStep = new HueHistoryStep(show, hide, HueLightDetail.ElementName);
            HueHistoryStateManager.instance.addStep(this._lightDetailHistoryStep);

        }
        else {
            hide();
        }
    }

    private hideLightDetail() {
        // clear all selected lights
        this.clearSelectedLights();

        // hide with history
        if (this._lightDetailHistoryStep) {
            HueHistoryStateManager.instance.goBefore(this._lightDetailHistoryStep);
        }
    }

    private toggleUnderDetailControls(show: boolean) {
        const controls = this.renderRoot.querySelectorAll('.detail-hide');
        controls.forEach((el) => {
            el.classList.toggle('hue-hidden', show);
        });

        // scroll content down to lights
        const dialogShadowRoot = this.shadowRoot?.querySelector('ha-dialog')?.shadowRoot;
        if (dialogShadowRoot) {
            const contentDiv = dialogShadowRoot.getElementById('content');
            if (contentDiv) {
                if (show) {
                    contentDiv.style.overflowY = 'hidden';
                    contentDiv.scrollBy({ top: contentDiv.scrollHeight, behavior: 'smooth' });
                }
                else {
                    contentDiv.style.overflowY = '';
                }
            }
        }
    }

    private afterSceneTileActivated(ev: CustomEvent<ITileEventDetail>) {
        // scroll to selected scene
        HueDialog.tileScrollTo(ev.detail.tileElement);
    }

    //#endregion

    //#region Scene groups

    private _openedSceneGroup: SceneGroup | null = null;
    private _sceneGroupStep: HueHistoryStep | undefined;
    private _renamingSceneGroup = false;
    private _sceneGroupError: string | null = null;

    private onSceneGroupOpen(ev: CustomEvent<ISceneGroupOpenEventDetail>) {
        let group = ev.detail.group;

        // open with history (back button closes the group panel, forward opens it again)
        const step: HueHistoryStep = new HueHistoryStep(
            () => {
                this._sceneGroupStep = step;
                this.setOpenedSceneGroup(group);
            },
            () => {
                this._sceneGroupStep = undefined;
                // shortcut: a rename failing after this exit leaves the new title for forward, until reload
                group = this._openedSceneGroup ?? group; // keep a rename for forward
                this.setOpenedSceneGroup(null);
            },
            HueDialogSceneGroupTile.ElementName
        );
        HueHistoryStateManager.instance.addStep(step);
    }

    private onSceneGroupOverlayClick(ev: Event) {
        // close only when clicked outside the panel
        if (ev.target === ev.currentTarget) {
            this.closeSceneGroup();
        }
    }

    private closeSceneGroup() {
        // step exit clears _sceneGroupStep
        if (this._sceneGroupStep) {
            HueHistoryStateManager.instance.goBefore(this._sceneGroupStep);
        }
    }

    private setOpenedSceneGroup(group: SceneGroup | null) {
        this._openedSceneGroup = group;
        this._renamingSceneGroup = false;
        this._sceneGroupError = null;
        this.requestUpdate('_openedSceneGroup');
    }

    private startSceneGroupRename() {
        this._renamingSceneGroup = true;
        this._sceneGroupError = null;
        this.requestUpdate();
        this.updateComplete.then(() => {
            const input = this.renderRoot.querySelector('.scene-group-title input') as HTMLInputElement | null;
            input?.focus();
            input?.select();
        });
    }

    private onSceneGroupRenameKey(ev: KeyboardEvent) {
        ev.stopPropagation(); // don't close the dialog on Escape
        if (ev.key === 'Enter') {
            (ev.target as HTMLInputElement).blur();
        }
        else if (ev.key === 'Escape') {
            this._renamingSceneGroup = false;
            this.requestUpdate();
        }
    }

    private async commitSceneGroupRename(ev: Event) {
        const group = this._openedSceneGroup;
        if (!this._renamingSceneGroup || !group)
            return;

        this._renamingSceneGroup = false;
        const newName = (ev.target as HTMLInputElement).value.trim();
        if (!newName || newName === group.title) {
            this.requestUpdate();
            return;
        }

        const sceneEntities = group.scenes.map(s => s.entity);
        const renamed = this._config.renameSceneGroup(group, newName);
        this.replaceOpenedSceneGroup(renamed);

        try {
            await SceneGroupRenamer.saveToDashboard(this._ctrl.hass, sceneEntities, group.section, group.title, newName);
        }
        catch (e) {
            log.error('Renaming of scene group failed', e);
            const reverted = this._config.renameSceneGroup(renamed, group.title);
            // the panel could be closed or show another group in the meantime
            if (this._openedSceneGroup === renamed) {
                this.replaceOpenedSceneGroup(reverted);
                this._sceneGroupError = localize(this._ctrl.hass, 'dialog.renameGroupFailed');
            }
        }
    }

    private replaceOpenedSceneGroup(group: SceneGroup) {
        this._openedSceneGroup = group;
        this.requestUpdate('_openedSceneGroup');
    }

    //#endregion

    //#region Tile-Scrollers

    private static tileScrollTo(el: HTMLElement) {
        if (!el)
            return;

        const tileScroller = el.closest('.tile-scroller') as HTMLElement;
        if (tileScroller == null)
            throw Error('Parent tile-scroller not found.');

        // get tile scroller bounds
        const tileScrollerStart = tileScroller.offsetLeft + tileScroller.scrollLeft;
        const tileScrollerEnd = tileScroller.clientWidth + tileScrollerStart;

        const minSpace = 10; // reasonable space before/after the element
        const elStart = el.offsetLeft - minSpace;
        const elEnd = el.offsetLeft + el.clientWidth + minSpace;

        // is reasonably visible?
        const isBefore = elStart < tileScrollerStart;
        const isAfter = elEnd > tileScrollerEnd;

        // if is inside or is outside on both sides (fail) - no scroll
        if (isBefore === isAfter)
            return;

        if (isBefore) {
            tileScroller.scrollBy({ left: elStart - tileScrollerStart, behavior: 'smooth' });
        }
        else {
            tileScroller.scrollBy({ left: elEnd - tileScrollerEnd, behavior: 'smooth' });
        }
    }

    //#endregion

    //#region show/hide

    private _historyStep: HueHistoryStep | undefined;

    /**
     * Insert and renders this dialog into <home-assistant>.
     */
    public show(): void {
        if (this._isRendered)
            throw new Error('Already rendered!');

        // open with history
        this._historyStep = new HueHistoryStep(
            () => this.showInternal(),
            () => this.close(),
            HueDialog.ElementName
        );
        HueHistoryStateManager.instance.addStep(this._historyStep);
    }

    private showInternal() {
        this._isRendered = true;

        // try to render ha-dialog as open
        const haDialog = this.getDialogElement();
        if (haDialog) {
            haDialog.open = true;
        }

        // append to DOM
        const haDom = document.getElementsByTagName('home-assistant');
        const haRoot = haDom.length ? haDom[0].shadowRoot : null;
        if (haRoot) {
            haRoot.appendChild(this);
        }
        else {
            document.body.appendChild(this);
        }

        // register update delegate (include hass - we need to update the dialog)
        this._ctrl.registerOnPropertyChanged(this._elementId, this.onChangeHandler, /* includeHass: */ true);
    }

    public close(): void {
        if (!this._isRendered)
            return;

        // try to find dialog
        const haDialog = this.getDialogElement();
        if (haDialog) {
            // if dialog close exists - will call onDialogClose event
            if (haDialog.close) {
                haDialog.close();
            }
            else {
                // since HA 2026.3 ha-dialog (wa-dialog based) has no close() method
                haDialog.open = false;
            }
        }
        else {
            // no haDialog found - use legacy way
            this.onDialogClose();
        }
    }

    private getDialogElement(): HaDialog | null {
        if (!this._isRendered || !this.renderRoot)
            return null;

        return this.renderRoot.querySelector('ha-dialog');
    }

    /** When the dialog is closed. Removes itself from the DOM. */
    private onDialogClose() {
        if (this._isRendered) {
            this.remove();

            // unregister update delegate
            this._ctrl.unregisterOnPropertyChanged(this._elementId);
            this._sliderSession.stop();
            this._displayObserver.stop();

            this._isRendered = false;
        }

        // go back in history
        if (this._historyStep) {
            HueHistoryStateManager.instance.goBefore(this._historyStep);
        }
    }

    //#endregion

    /**
     * Default ha-dialog styles from HA.
     * See https://github.com/home-assistant/frontend/blob/dev/src/resources/styles.ts
     */
    private static readonly haStyleDialog = css`
  ha-dialog,
  ha-adaptive-dialog {
    --mdc-dialog-min-width: 400px;
    --mdc-dialog-max-width: 600px;
    --mdc-dialog-max-width: min(600px, 95vw);
    --justify-action-buttons: space-between;
    --dialog-container-padding: var(--safe-area-inset-top, 0)
      var(--safe-area-inset-right, 0) var(--safe-area-inset-bottom, 0)
      var(--safe-area-inset-left, 0);
    --dialog-surface-padding: 0px;
  }

  ha-dialog .form,
  ha-adaptive-dialog .form {
    color: var(--primary-text-color);
  }

  a {
    color: var(--primary-color);
  }

  /* make dialog fullscreen on small screens */
  @media all and (max-width: 450px), all and (max-height: 500px) {
    ha-dialog,
    ha-adaptive-dialog {
      --mdc-dialog-min-width: 100vw;
      --mdc-dialog-max-width: 100vw;
      --mdc-dialog-min-height: 100vh;
      --mdc-dialog-min-height: 100svh;
      --mdc-dialog-max-height: 100vh;
      --mdc-dialog-max-height: 100svh;
      --dialog-container-padding: 0px;
      --dialog-surface-padding: var(--safe-area-inset-top, 0)
        var(--safe-area-inset-right, 0) var(--safe-area-inset-bottom, 0)
        var(--safe-area-inset-left, 0);
      --vertical-align-dialog: flex-end;
    }
    ha-dialog {
      --ha-dialog-border-radius: var(--ha-border-radius-square);
    }
  }
  .error {
    color: var(--error-color);
  }
`;

    private static readonly headerMargin = 8;
    private static readonly tileGap = 10;
    // shortcut: 3 tiles (dialog-tile width 85px) fit a ~320px phone, recheck when the tile width changes
    private static readonly oneRowMaxTiles = 3;
    private static readonly haPadding = 24;

    public static override get styles() {
        return [
            HueDialog.haStyleDialog,
            ViewUtils.SwitchStyles,
            ViewUtils.HueSliderStyles,
            css`
    /* hiding controls when light detail is open */
    .detail-hide {
        transition:${unsafeCSS(Consts.TransitionDefault)};
    }

    .hue-hidden {
        opacity: 0;
        pointer-events: none;
    }

    /* same color header */
    .hue-heading {
        --hue-heading-text-color: var(--hue-text-color, ${unsafeCSS(Consts.ThemeDialogHeadingColorVar)});
        
        background:var(--hue-background, ${unsafeCSS(Consts.ThemeCardBackgroundVar)} );
        box-shadow:var(--hue-box-shadow), 0px 5px 10px rgba(0,0,0,0.5);
        transition:${unsafeCSS(Consts.TransitionDefault)};

        border-bottom-left-radius: var(--ha-dialog-border-radius, 28px);
        border-bottom-right-radius: var(--ha-dialog-border-radius, 28px);
        padding-bottom: calc(var(--ha-dialog-border-radius, 28px) / 2);

        /* HA will show bottom border when scrolled down */
        border-bottom-width: 0;

        overflow:hidden;

        /* is above the backdrop */
        z-index:1;
    }
    .hue-heading ha-icon-button,
    .hue-heading .main-title {
        color:var(--hue-heading-text-color);
    }
    ha-dialog-header {
        --mdc-theme-on-primary: var(--hue-heading-text-color);
        --mdc-theme-primary: transparent;
        flex-shrink: 0;
        display: block;
    }
    .hue-heading ha-switch {
        padding: 12px;
    }
    .hue-heading .brightness-slider {
        width: 100%;
    }
    .hue-heading input.brightness-slider {
        width: calc(100% - 36px);
        margin: 4px 18px 6px;
    }
    .hue-heading ha-slider.brightness-slider {
        width: calc(100% - 36px);
        margin: 18px;
        margin-top: 12px;
    }
    /* Disable the bottom border radius */
    /* in default styles: --ha-border-radius=0 in this case */
    /*
    @media all and (max-width: 450px), all and (max-height: 500px) {
        border-bottom-left-radius: none;
        border-bottom-right-radius: none;
        padding-bottom: none;
    }
    */

    /* titles */
    .header{
        display: flex;
        flex-direction: row;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 0;
    }
    .header .title{
        color: ${unsafeCSS(Consts.ThemeSecondaryTextColorVar)};
    }

    .content {
        outline: none;
        padding-top: var(--ha-space-6);
    }

    /* tiles - scenes, lights */
    .tile-scroller {
        display: flex;
        flex-flow: column;
        /*gap: ${HueDialog.tileGap}px;*/
        max-width: 100%;
        overflow-x: auto;
        overflow-y: hidden;
        padding: 0 ${HueDialog.haPadding}px;
        margin: 0 -${HueDialog.haPadding}px;
    }
    /* width */
    ::-webkit-scrollbar {
        height: 10px;
    }

    /* Track */
    ::-webkit-scrollbar-track {
        background: transparent;
        /*background: #f1f1f1;*/
    }
    
    /* Handle */
    ::-webkit-scrollbar-thumb {
        border-radius: 5px;
        background: #888; 
    }

    /* Handle on hover */
    ::-webkit-scrollbar-thumb:hover {
        background: #555; 
    }

    @media screen and (max-width: 768px){
        ::-webkit-scrollbar {
            -webkit-appearance: none;
            height: 0px;
            background: transparent;
        }
    }

    .tiles {
        display: flex;
        flex-flow: row;
        gap: ${HueDialog.tileGap}px;
        margin-bottom: ${HueDialog.tileGap}px;
    }
    .tile-scroller .tiles:first-child{
        margin-top: ${HueDialog.headerMargin}px;
    }
    .tiles::after {
        /* Flex loosing right padding, when overflowing */
        content: '';
        min-width: ${HueDialog.haPadding - HueDialog.tileGap}px;
    }

    /* Scene tiles */
    .tile-scroller.scene-tiles{
        min-height: 100px;
    }

    /* Scene group panel */
    .scene-group-overlay {
        position: fixed;
        inset: 0;
        z-index: 5;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: ${HueDialog.haPadding}px;
        background: rgba(0, 0, 0, .5);
        -webkit-backdrop-filter: blur(24px);
        backdrop-filter: blur(24px);
        animation: scene-group-fade .2s ease-out;
    }
    .scene-group-panel {
        box-sizing: border-box;
        width: 100%;
        max-width: 500px;
        padding: ${HueDialog.haPadding}px 0 ${HueDialog.haPadding - HueDialog.tileGap}px;
        border-radius: 24px;
        background: var(--ha-dialog-surface-background, var(--card-background-color));
        background: color-mix(in srgb, var(--ha-dialog-surface-background, var(--card-background-color)) 92%, white);
        box-shadow: 0 8px 32px rgba(0, 0, 0, .4);
        animation: scene-group-zoom .2s ease-out;
    }
    .scene-group-panel .tile-scroller {
        margin: 0;
    }
    .scene-group-title {
        display: flex;
        align-items: center;
        gap: 4px;
        min-height: 48px;
        padding: 0 ${HueDialog.haPadding - 8}px 0 ${HueDialog.haPadding}px;
        font-size: 20px;
        font-weight: 500;
        color: var(--mdc-dialog-heading-ink-color, ${unsafeCSS(Consts.ThemePrimaryTextColorVar)});
    }
    .scene-group-title .name {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .scene-group-title input {
        flex: 1;
        min-width: 0;
        font: inherit;
        color: inherit;
        background: rgba(255, 255, 255, .08);
        border: none;
        border-radius: 8px;
        padding: 6px 8px;
        outline: 2px solid var(--primary-color);
    }
    .scene-group-title .rename {
        border-radius: 50%;
        background: rgba(255, 255, 255, .08);
        --mdc-icon-size: 20px;
    }
    .scene-group-error {
        padding: 0 ${HueDialog.haPadding}px;
        color: var(--error-color);
        font-size: 14px;
    }
    @keyframes scene-group-fade {
        from { opacity: 0; }
    }
    @keyframes scene-group-zoom {
        from { transform: scale(.92); }
    }

    /* Light tiles */
    .tile-scroller.light-tiles{
        transition: ${unsafeCSS(Consts.TransitionDefault)};
        bottom: 100px;
    }

    @media all and (max-width: 450px), all and (max-height: 500px){
        .detail-active .tile-scroller.light-tiles{
            position: absolute;
            bottom: 30px;
            width: calc(100% - ${2 * HueDialog.haPadding}px);
        }
    }
    `];
    }

    private _backdropSet = false;
    private _lightDetailElement: HueLightDetail | null = null;

    private tryCreateBackdropAndLightDetail(throwError = false) {
        // Allow gradient backdrop on dialog
        if (!this._backdropSet || !this._lightDetailElement) {

            // Trying to find surface element (it's not available during first load)
            const dialogShadowRoot = this.shadowRoot?.querySelector('ha-dialog')?.shadowRoot;
            const surface = dialogShadowRoot && dialogShadowRoot.querySelector('wa-dialog') as HTMLElement;

            // finally got surface element, let's create backdrop and other stuff
            if (surface) {

                if (!this._backdropSet) {
                    const backdropElement = document.createElement('div');
                    backdropElement.id = 'hue-backdrop';
                    backdropElement.style.position = 'absolute';
                    backdropElement.style.width = '100%';
                    backdropElement.style.height = '100%';
                    backdropElement.style.borderRadius = 'var(--ha-dialog-border-radius, 28px)'; // same as dialog
                    backdropElement.style.background = 'var(--hue-background)';
                    backdropElement.style.transition = Consts.TransitionDefault;

                    const mask = 'linear-gradient(rgba(255, 255, 255, .25) 0%, transparent 70%)';
                    backdropElement.style.mask = mask;
                    backdropElement.style.webkitMask = mask;
                    //backdropElement.style.zIndex = '0';

                    // if the browser doesn't support mask - don't render the backdrop element
                    if (backdropElement.style.mask || backdropElement.style.webkitMask) {
                        surface.prepend(backdropElement);
                    }

                    this._backdropSet = true;
                }

                if (!this._lightDetailElement) {
                    const detailElement = new HueLightDetail();
                    detailElement.style.position = 'absolute';
                    detailElement.style.width = '100%';
                    // the dialog surface has safe-area padding in the companion app (notch, home indicator),
                    // absolute positioning ignores that padding, so we need to respect it manually
                    detailElement.style.top = 'var(--safe-area-inset-top, 0px)';
                    detailElement.style.height = 'calc(100% - 200px - var(--safe-area-inset-top, 0px) - var(--safe-area-inset-bottom, 0px))';
                    detailElement.style.zIndex = '2'; // over header

                    detailElement.areaController = this._ctrl;
                    detailElement.liveUpdate = this._config.liveUpdate;

                    // action for show and hide
                    detailElement.addEventListener('show', () => {
                        this.toggleUnderDetailControls(true);
                    });
                    detailElement.addEventListener('hide', () => {
                        this.toggleUnderDetailControls(false);
                        this.hideLightDetail();
                    });
                    // when lightContainer changes from picker
                    detailElement.addEventListener('lightcontainer-change', () => {
                        this.loadSelectedLights(detailElement);
                    });

                    surface.prepend(detailElement);

                    this._lightDetailElement = detailElement;
                }
            }
            else if (throwError) {
                throw new Error('Cannot create backdrop and lightDetail. Surface not found.');
            }
        }
    }

    // Can't be named 'updateStyles', because HA searches for that method and calls it instead of applying theme
    private updateStylesInner(isFirst: boolean): void {
        const configBgColor = this._config.getHueScreenBgColor();

        // ## Content styles
        if (isFirst) {
            // apply theme
            ThemeHelper.applyTheme(this, this._ctrl.hass.themes, this._config.theme);

            // To help change themes on the fly
            ThemeHelper.setDialogThemeStyles(this, '--hue-screen-background', configBgColor.isThemeColor() || this._config.getOffColor().isThemeColor());

            let contentBg = null;
            let contentFg = null;
            if (!configBgColor.isThemeColor()) {
                contentBg = configBgColor;
                contentFg = contentBg.getForeground(Consts.DialogFgLightColor, Consts.DarkColor, +120); // for most colors use dark

                this.style.setProperty(
                    '--hue-screen-background',
                    contentBg.toString()
                );
                this.style.setProperty(
                    '--primary-text-color',
                    contentFg.toString()
                );
            }
            else {
                this.style.setProperty(
                    '--hue-screen-back-button-color',
                    Consts.ThemePrimaryTextColorVar
                );
            }
        }

        // ## Heading styles
        const heading = this.renderRoot.querySelector('.hue-heading') as Element;
        if (!heading)
            throw new Error('Hue heading not found!');

        let offBackground: Background | null;
        // if the user sets custom off color - use it
        if (this._config.wasOffColorSet) {
            const offColor = this._config.getOffColor();
            if (!offColor.isThemeColor()) {
                offBackground = new Background([offColor.getBaseColor()]);
            }
            else {
                offBackground = null;
            }
        }
        else {
            offBackground = new Background([new Color(Consts.DialogOffColor)]);
        }

        const bfg = ViewUtils.calculateBackAndForeground(this._ctrl, offBackground, true);
        const shadow = ViewUtils.calculateDefaultShadow(heading, this._ctrl, this._config.offShadow);

        if (this._config.hueBorders) {
            this.style.setProperty(
                '--ha-dialog-border-radius',
                Consts.HueBorderRadius + 'px'
            );
        }

        this.style.setProperty(
            '--hue-background',
            bfg.background?.toString() ?? Consts.ThemeCardBackgroundVar
        );
        this.style.setProperty(
            '--hue-box-shadow',
            shadow
        );

        if (bfg.foreground != null) {
            this.style.setProperty(
                '--hue-text-color',
                bfg.foreground.toString()
            );
        }
        else {
            this.style.removeProperty('--hue-text-color');
        }

        // sometimes the element is not yet displayed, so we need to calculate shadow later
        if (!shadow) {
            this._displayObserver.waitForDisplay(heading);
        }
        else {
            this._displayObserver.stop();
        }
    }

    private onChangeHandler = () => this.onChangeCallback();
    private onChangeCallback() {
        this.requestUpdate();
        this.updateStylesInner(false);
    }

    protected override render() {
        this._isRendered = true;

        // inspiration: https://github.com/home-assistant/frontend/blob/dev/src/dialogs/more-info/ha-more-info-dialog.ts

        const cardTitle = this._config.getTitle(this._ctrl).resolveToString(this._ctrl.hass);
        const mdiClose = 'mdi:close';
        type SceneTile = { kind: 'scene', config: SceneConfig } | { kind: 'group', group: SceneGroup } | { kind: 'preset', config: PresetConfig };
        const openedGroup = this._openedSceneGroup;
        const toTile = (item: SceneConfig | SceneGroup): SceneTile => item instanceof SceneGroup
            ? { kind: 'group', group: item }
            : { kind: 'scene', config: item };

        // scene sections (titled sections are shown after the default one)
        const sceneSections: { title?: string, tiles: SceneTile[] }[] = [];
        this._config.sceneProvider.forEach(provider => {
            if (provider === SceneProvider.HaScenes) {
                this._config.getSceneSections().forEach(section => {
                    const tiles = section.items.map(toTile);
                    const existing = !section.title && sceneSections.find(x => !x.title);
                    if (existing) {
                        existing.tiles.push(...tiles);
                    }
                    else {
                        sceneSections.push({ title: section.title, tiles });
                    }
                });
            }
            else if (provider === SceneProvider.ScenePresets) {
                const tiles = this._config.presets.map(presetConfig => ({ kind: 'preset' as const, config: presetConfig }));
                const defaultSection = sceneSections.find(x => !x.title);
                if (defaultSection) {
                    defaultSection.tiles.push(...tiles);
                }
                else {
                    sceneSections.push({ tiles });
                }
            }
        });

        const renderSceneTile = (tile: SceneTile) => {
            if (tile.kind === 'scene') {
                return html`<${unsafeStatic(HueDialogSceneHATile.ElementName)}
                                .cardTitle=${cardTitle}
                                .sceneConfig=${tile.config}
                                @activated=${(e: CustomEvent) => this.afterSceneTileActivated(e)}
                                .hass=${this._ctrl.hass}
                                .actionHandler=${this._actionHandler}>
                            </${unsafeStatic(HueDialogSceneHATile.ElementName)}>`;
            }
            else if (tile.kind === 'group') {
                return html`<${unsafeStatic(HueDialogSceneGroupTile.ElementName)}
                                .group=${tile.group}
                                @group-open=${(e: CustomEvent<ISceneGroupOpenEventDetail>) => this.onSceneGroupOpen(e)}
                                .hass=${this._ctrl.hass}
                                .actionHandler=${this._actionHandler}>
                            </${unsafeStatic(HueDialogSceneGroupTile.ElementName)}>`;
            }
            else if (tile.kind === 'preset') {
                return html`<${unsafeStatic(HueDialogScenePresetTile.ElementName)}
                                .presetConfig=${tile.config}
                                .targets=${this._config.getPresetTargets()}
                                @activated=${(e: CustomEvent) => this.afterSceneTileActivated(e)}
                                .hass=${this._ctrl.hass}
                                .actionHandler=${this._actionHandler}>
                            </${unsafeStatic(HueDialogScenePresetTile.ElementName)}>`;
            }

            return nothing;
        };

        // up to 3 tiles fit one row even on a phone, more tiles scroll in two rows
        const renderSceneTileRows = (tiles: SceneTile[]) => tiles.length <= HueDialog.oneRowMaxTiles
            ? html`<div class='tiles'>${tiles.map(tile => renderSceneTile(tile))}</div>`
            : html`<div class='tiles'>${tiles.map((tile, i) => i % 2 === 1 ? nothing : renderSceneTile(tile))}</div>
                <div class='tiles'>${tiles.map((tile, i) => i % 2 === 0 ? nothing : renderSceneTile(tile))}</div>`;

        // opened scene group - shown as a panel over the blurred dialog (like scene collections in the Hue app)
        const groupTiles: SceneTile[] = openedGroup ? openedGroup.scenes.map(toTile) : [];
        const canRename = !!this._ctrl.hass?.user?.is_admin;
        const groupName = this._renamingSceneGroup
            ? html`<input .value=${openedGroup?.title ?? ''}
                    aria-label=${localize(this._ctrl.hass, 'dialog.renameGroup')}
                    @keydown=${(e: KeyboardEvent) => this.onSceneGroupRenameKey(e)}
                    @blur=${(e: Event) => this.commitSceneGroupRename(e)} />`
            : html`<span class='name'>${openedGroup?.title}</span>`;
        const groupRename = canRename && !this._renamingSceneGroup
            ? html`<ha-icon-button class='rename' .label=${localize(this._ctrl.hass, 'dialog.renameGroup')} @click=${() => this.startSceneGroupRename()}><ha-icon icon='mdi:pencil'></ha-icon></ha-icon-button>`
            : nothing;
        const groupPanel = openedGroup
            ? html`<div class='scene-group-overlay' @click=${(e: Event) => this.onSceneGroupOverlayClick(e)}>
                    <div class='scene-group-panel'>
                        <div class='scene-group-title'>${groupName}${groupRename}</div>
                        ${this._sceneGroupError ? html`<div class='scene-group-error'>${this._sceneGroupError}</div>` : nothing}
                        <div class='tile-scroller' ${horizontalScroll()}>
                            ${renderSceneTileRows(groupTiles)}
                        </div>
                    </div>
                </div>`
            : nothing;

        /* eslint-disable @/indent */
        return html`
        <ha-dialog
          open
          @closed=${() => this.onDialogClose()}
          .heading=${cardTitle}
          hideActions
        >
          <ha-dialog-header slot="header" class="hue-heading detail-hide">
            <ha-icon-button
              slot="navigationIcon"
              data-dialog="close"
              dialogAction="cancel"
            >
              <ha-icon
                icon=${mdiClose}
                style="height:auto"
              >
              </ha-icon>
            </ha-icon-button>
            <div
              slot="title"
              class="main-title"
              .title=${cardTitle}
            >
              ${cardTitle}
            </div>
            <div slot="actionItems">
              ${ViewUtils.createSwitch(this._ctrl, this.onChangeHandler, this._config.switchOnScene)}
            </div>
            ${ViewUtils.createSlider(this._ctrl, this._config, this._config.hueScreenSlider, this.onChangeHandler, this._sliderSession)}
          </ha-dialog-header>
          <div class="${classMap({
            'content': true,
            'detail-active': !!this._selectedLights.length
        })}" tabindex="-1" dialogInitialFocus>
            ${sceneSections.map((section, i) => html`
            <div class='header detail-hide'>
                <div class='title'>${section.title ?? (i === 0 && section.tiles.length ? localize(this._ctrl.hass, 'dialog.scenes') : nothing)}</div>
            </div>
            <div class='tile-scroller scene-tiles detail-hide' ${horizontalScroll()}>
                ${renderSceneTileRows(section.tiles)}
            </div>`)}

            <div class='header detail-hide'>
                <div class='title'>${localize(this._ctrl.hass, 'dialog.lights')}</div>
            </div>
            <div class='tile-scroller light-tiles' ${horizontalScroll()}>
                <div class='tiles'>
                    ${(this._ctrl.getLights().map((l) =>
                    html`<${unsafeStatic(HueDialogLightTile.ElementName)}
                            .cardTitle=${cardTitle}
                            .lightContainer=${l}
                            .entityConfig=${this._entitiesConfig.getConfig(l.getEntityId())}
                            .isSelected=${this._selectedLights.indexOf(l) >= 0}
                            .isUnselected=${this._selectedLights.length && this._selectedLights.indexOf(l) === -1}
                            @selected-change=${(e: CustomEvent) => this.onLightSelected(e)}
                            .defaultColor=${this._config.getDefaultColor()}
                            .hass=${this._ctrl.hass}
                            .actionHandler=${this._actionHandler}>
                        </${unsafeStatic(HueDialogLightTile.ElementName)}>`))}
                </div>
            </div>
          </div>
          ${groupPanel}
        </ha-dialog>
        `;
        /* eslint-enable @/indent */
    }

    //#region updateStyles hooks

    protected override updated(changedProps: PropertyValues): void {
        super.updated(changedProps);

        this.updateStylesInner(false);
    }

    public override connectedCallback(): void {
        super.connectedCallback();

        this.updateComplete.then(() => {
            this.tryCreateBackdropAndLightDetail(true);
            this.updateStylesInner(true);
        });
    }

    //#endregion
}

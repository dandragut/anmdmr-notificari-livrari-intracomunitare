/**
 * @license
 * Copyright (c) 2014, 2026, Oracle and/or its affiliates.
 * Licensed under The Universal Permissive License (UPL), Version 1.0
 * as shown at https://oss.oracle.com/licenses/upl/
 * @ignore
 */
/*
 * Your application specific code will go here
 */
define(['knockout', 'ojs/ojcontext', 'ojs/ojmodule-element-utils', 'ojs/ojresponsiveutils', 'ojs/ojresponsiveknockoututils', 'ojs/ojcorerouter', 'ojs/ojmodulerouter-adapter', 'ojs/ojknockoutrouteradapter', 'ojs/ojarraydataprovider', 'ojs/ojknockouttemplateutils', 'ojL10n!resources/nls/translations', 'ojs/ojmodule-element', 'ojs/ojknockout'],
  function(ko, Context, moduleUtils, ResponsiveUtils, ResponsiveKnockoutUtils, CoreRouter, ModuleRouterAdapter, KnockoutRouterAdapter, ArrayDataProvider, KnockoutTemplateUtils, translations) {

     function ControllerViewModel() {

        this.KnockoutTemplateUtils = KnockoutTemplateUtils;
        this.translations = translations;
        this.language = document.documentElement.lang;
        this.changeLanguage = (event) => {
          if (event.detail.selectedValue !== this.language) {
            const url = new URL(window.location.href);
            if (event.detail.selectedValue === 'ro') {
              url.searchParams.delete('lang');
            } else {
              url.searchParams.set('lang', event.detail.selectedValue);
            }
            window.location.assign(url.href);
          }
        };

        // Handle announcements sent when pages change, for Accessibility.
        this.manner = ko.observable('polite');
        this.message = ko.observable();

        announcementHandler = (event) => {
          this.message(event.detail.message);
          this.manner(event.detail.manner);
      };

      document.getElementById('globalBody').addEventListener('announce', announcementHandler, false);

      // Media queries for responsive layouts
      const smQuery = ResponsiveUtils.getFrameworkQuery(ResponsiveUtils.FRAMEWORK_QUERY_KEY.SM_ONLY);
      this.smScreen = ResponsiveKnockoutUtils.createMediaQueryObservable(smQuery);

      let navData = [
        { path: '', redirect: 'notificari' },
        { path: 'notificari', detail: { label: translations.notifications, iconClass: 'oj-ux-ico-file-pdf' } },
        { path: 'about', detail: { label: translations.about, iconClass: 'oj-ux-ico-information-s' } }
      ];
      // Router state uses a single tab query parameter; an absent tab selects notifications.
      const tabUrlAdapter = {
        getRoutesForUrl: () => {
          const params = new URL(window.location.href).searchParams;
          const legacyPath = params.get('ojr');
          const path = params.get('tab') || (legacyPath && legacyPath.replace(/^\//, '')) || 'notificari';
          return [{ path, params: {} }];
        },
        getUrlForRoutes: routes => {
          const url = new URL(window.location.href);
          url.searchParams.delete('ojr');
          if (routes.length && routes[0].path !== 'notificari') {
            url.searchParams.set('tab', routes[0].path);
          } else {
            url.searchParams.delete('tab');
          }
          return url.pathname + url.search + url.hash;
        }
      };
      let router = new CoreRouter(navData, {
        urlAdapter: tabUrlAdapter
      });
      router.sync();

      this.moduleAdapter = new ModuleRouterAdapter(router);

      this.selection = new KnockoutRouterAdapter(router);

      // Setup the navDataProvider with the routes, excluding the first redirected
      // route.
      this.navDataProvider = new ArrayDataProvider(navData.slice(1), {keyAttributes: "path"});

      // Header
      // Application Name used in Branding Area
      this.appName = ko.observable(translations.appName);
      // Footer
      this.footerLinks = [
        { name: translations.contactUs, linkId: 'contactUs', linkTarget: 'https://docs.google.com/forms/d/e/1FAIpQLSexRBmqFnlRSCECZvCVsC1Cn7rskiQWAKnwDKoo60-fx1CzlA/viewform?usp=publish-editor' }
      ];
     }

     // release the application bootstrap busy state
     Context.getPageContext().getBusyContext().applicationBootstrapComplete();

     return new ControllerViewModel();
  }
);

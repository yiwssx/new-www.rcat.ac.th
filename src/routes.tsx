import type { QueryClient } from "@tanstack/react-query";
import type { PublicReadTransport } from "./features/public-read/request";
import { createRootRouteWithContext, createRoute, createRouter } from "@tanstack/react-router";
import {
  AccountSecurityPage,
  ActivateAccountPage,
  BackupPage,
  CalendarPage,
  CapabilityGuard,
  CarouselPage,
  CmsAuthRouteLayout,
  ContentPage,
  ContentEditorRoutePage,
  OrganizationPage,
  DashboardPage,
  DocumentsPage,
  ExternalServicesPage,
  IntegrationsPage,
  LoginPage,
  MediaPage,
  MenuPage,
  NotFoundPage,
  ProtectedLayout,
  PublicAchievementsPage,
  PublicAnnouncementsPage,
  PublicBlogPage,
  PublicCalendarPage,
  PublicComplaintPage,
  PublicContactPage,
  PublicCookiePolicyPage,
  PublicPrivacyPolicyPage,
  PublicContentDetailRoute,
  PublicOrganizationDetailRoute,
  PublicDepartmentsPage,
  PublicDocumentsPage,
  PublicHomePage,
  PublicIta2569Page,
  PublicNewsPage,
  PublicRouteLayout,
  PublicSearchPage,
  RootRouteLayout,
  ResetPasswordPage,
  SettingsPage,
  SettingsOverviewPage,
  SystemHealthPage,
  UsersPage
} from "./routeComponents";
import { settingsCategories } from "./config/adminSettingsCategories";
import {
  getCmsRouteHead,
  getPublicContentRouteHead,
  getPublicOrganizationRouteHead,
  getPublicLayoutRouteHead,
  getRootRouteHead,
  getStaticPublicRouteHead
} from "./public/routing/publicRouteHead";
import {
  getAnnouncementPagesLoaderInput,
  getContentArchiveLoaderInput,
  loadPublicCmsSnapshotData,
  loadPublicContentDetailData,
  loadPublicOrganizationDetailData,
  loadPublicContentListData,
  loadPublicContentPermalinkData,
  loadPublicDocumentListData,
  loadPublicEventListData,
  loadPublicHomeData,
  loadPublicProgramListData,
  loadPublicAchievementsData,
  loadPublicSearchResultsData,
  loadPublicShellData
} from "./public/routing/publicRouteLoaders";
import {
  validatePublicAnnouncementsSearch,
  validatePublicFilteredPaginatedSearch,
  validatePublicPaginatedSearch,
  validatePublicSearchRouteSearch
} from "./public/routing/searchParams";
import { dehydrateAppQueryClient, hydrateAppQueryClient } from "./queryHydration";

export interface AppRouterContext {
  queryClient: QueryClient;
  documentMode: boolean;
  publicReadTransport?: PublicReadTransport;
}

export interface CreateAppRouterInput {
  queryClient: QueryClient;
  documentMode?: boolean;
  cspNonce?: string;
  publicReadTransport?: PublicReadTransport;
}

const rootRoute = createRootRouteWithContext<AppRouterContext>()({
  head: getRootRouteHead,
  component: RootRouteLayout,
  notFoundComponent: NotFoundPage
});

const publicLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "public-layout",
  loader: ({ context }) => loadPublicShellData(context),
  head: ({ loaderData }) => getPublicLayoutRouteHead(loaderData),
  component: PublicRouteLayout
});

const publicHomeRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "/",
  loader: ({ context }) => loadPublicHomeData(context),
  head: ({ loaderData, matches }) => getStaticPublicRouteHead("/", undefined, { loaderData, matches }),
  component: PublicHomePage
});

const publicDepartmentsRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "departments",
  validateSearch: validatePublicPaginatedSearch,
  loader: ({ context }) => loadPublicProgramListData(context),
  head: ({ match }) => getStaticPublicRouteHead("/departments", match.search),
  component: PublicDepartmentsPage
});

const publicNewsRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "news",
  validateSearch: validatePublicFilteredPaginatedSearch,
  loaderDeps: ({ search }) => getContentArchiveLoaderInput(search),
  loader: ({ context, deps }) => loadPublicContentListData(context, "news", undefined, deps),
  head: ({ match }) => getStaticPublicRouteHead("/news", match.search),
  component: PublicNewsPage
});

const publicAnnouncementsRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "announcements",
  validateSearch: validatePublicAnnouncementsSearch,
  loaderDeps: ({ search }) => getAnnouncementPagesLoaderInput(search),
  loader: ({ context, deps }) => loadPublicContentListData(context, "announcements", deps),
  head: ({ match }) => getStaticPublicRouteHead("/announcements", match.search),
  component: PublicAnnouncementsPage
});

const publicAchievementsRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "achievements",
  validateSearch: validatePublicPaginatedSearch,
  loaderDeps: ({ search }) => ({ page: search.page ?? 1 }),
  loader: ({ context, deps }) => loadPublicAchievementsData(context, deps.page),
  head: ({ match }) => getStaticPublicRouteHead("/achievements", match.search),
  component: PublicAchievementsPage
});

const publicBlogRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "blog",
  validateSearch: validatePublicFilteredPaginatedSearch,
  loaderDeps: ({ search }) => getContentArchiveLoaderInput(search),
  loader: ({ context, deps }) => loadPublicContentListData(context, "blog", undefined, deps),
  head: ({ match }) => getStaticPublicRouteHead("/blog", match.search),
  component: PublicBlogPage
});

const publicDocumentsRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "documents",
  validateSearch: validatePublicPaginatedSearch,
  loader: ({ context }) => loadPublicDocumentListData(context),
  head: ({ match }) => getStaticPublicRouteHead("/documents", match.search),
  component: PublicDocumentsPage
});

const publicCalendarRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "calendar",
  validateSearch: validatePublicPaginatedSearch,
  loader: ({ context }) => loadPublicEventListData(context),
  head: ({ match }) => getStaticPublicRouteHead("/calendar", match.search),
  component: PublicCalendarPage
});

const publicContactRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "contact",
  loader: ({ context }) => loadPublicCmsSnapshotData(context),
  head: () => getStaticPublicRouteHead("/contact"),
  component: PublicContactPage
});

const publicPrivacyPolicyRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "privacy-policy",
  head: () => getStaticPublicRouteHead("/privacy-policy"),
  component: PublicPrivacyPolicyPage
});

const publicCookiePolicyRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "cookie-policy",
  head: () => getStaticPublicRouteHead("/cookie-policy"),
  component: PublicCookiePolicyPage
});

const publicComplaintRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "complaint",
  head: () => getStaticPublicRouteHead("/complaint"),
  component: PublicComplaintPage
});

const publicIta2569Route = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "ita2569",
  head: () => getStaticPublicRouteHead("/ita2569"),
  component: PublicIta2569Page
});

const publicSearchRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "search",
  validateSearch: validatePublicSearchRouteSearch,
  loaderDeps: ({ search }) => ({ query: search.q, page: search.page }),
  loader: ({ context, deps }) => loadPublicSearchResultsData(context, deps),
  head: ({ match, loaderData, matches }) => getStaticPublicRouteHead("/search", match.search, { loaderData, matches }),
  component: PublicSearchPage
});

const publicContentDetailRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "content/$slug",
  loader: ({ context, params }) => loadPublicContentDetailData(context, params.slug),
  head: ({ params, loaderData, matches }) => getPublicContentRouteHead(params.slug, loaderData, { matches }),
  component: PublicContentDetailRoute
});

const publicOrganizationDetailRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "organization/$slug",
  loader: ({ context, params }) => loadPublicOrganizationDetailData(context, params.slug),
  head: ({ params, loaderData, matches }) => getPublicOrganizationRouteHead(params.slug, loaderData, { matches }),
  component: PublicOrganizationDetailRoute
});

const publicPermalinkRoute = createRoute({
  getParentRoute: () => publicLayoutRoute,
  path: "$slug",
  loader: ({ context, params }) => loadPublicContentPermalinkData(context, params.slug),
  head: ({ params, loaderData, matches }) => getPublicContentRouteHead(params.slug, loaderData, { matches }),
  component: PublicContentDetailRoute
});

const cmsAuthLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "cms-auth-layout",
  head: getCmsRouteHead,
  component: CmsAuthRouteLayout
});

const loginRoute = createRoute({
  getParentRoute: () => cmsAuthLayoutRoute,
  path: "login",
  component: LoginPage
});

const activateAccountRoute = createRoute({
  getParentRoute: () => cmsAuthLayoutRoute,
  path: "activate-account",
  component: ActivateAccountPage
});

const resetPasswordRoute = createRoute({
  getParentRoute: () => cmsAuthLayoutRoute,
  path: "reset-password",
  component: ResetPasswordPage
});

const adminRoute = createRoute({
  getParentRoute: () => cmsAuthLayoutRoute,
  path: "admin",
  component: ProtectedLayout
});

const adminDashboardRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "/",
  component: () => (
    <CapabilityGuard capability="dashboard.read">
      <DashboardPage />
    </CapabilityGuard>
  )
});

const adminSystemHealthRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "system-health",
  component: () => (
    <CapabilityGuard capability="dashboard.read">
      <SystemHealthPage />
    </CapabilityGuard>
  )
});

const adminContentRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "content",
  component: () => (
    <CapabilityGuard capability="content.read">
      <ContentPage />
    </CapabilityGuard>
  )
});

const adminContentNewRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "content/new",
  component: () => (
    <CapabilityGuard capability="content.create">
      <ContentEditorRoutePage mode="create" />
    </CapabilityGuard>
  )
});

const adminContentEditRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "content/$contentId/edit",
  component: () => (
    <CapabilityGuard capability="content.update">
      <ContentEditorRoutePage mode="edit" />
    </CapabilityGuard>
  )
});

const adminOrganizationRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "organization",
  component: () => (
    <CapabilityGuard capability="organization.read">
      <OrganizationPage view="overview" />
    </CapabilityGuard>
  )
});

const adminOrganizationChildRoutes = (["units", "personnel", "positions", "assignments", "charts"] as const).map(
  (view) =>
    createRoute({
      getParentRoute: () => adminRoute,
      path: `organization/${view}`,
      component: () => (
        <CapabilityGuard capability="organization.read">
          <OrganizationPage view={view} />
        </CapabilityGuard>
      )
    })
);

const adminDocumentsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "documents",
  component: () => (
    <CapabilityGuard capability="documents.read">
      <DocumentsPage />
    </CapabilityGuard>
  )
});

const adminCarouselRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "carousel",
  component: () => (
    <CapabilityGuard capability="carousel.read">
      <CarouselPage />
    </CapabilityGuard>
  )
});

const adminExternalServicesRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "external-services",
  component: () => (
    <CapabilityGuard capability="external-services.read">
      <ExternalServicesPage />
    </CapabilityGuard>
  )
});

const adminMediaRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "media",
  component: () => (
    <CapabilityGuard capability="media.read">
      <MediaPage />
    </CapabilityGuard>
  )
});

const adminCalendarRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "calendar",
  component: () => (
    <CapabilityGuard capability="events.read">
      <CalendarPage />
    </CapabilityGuard>
  )
});

const adminMenuRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "menus",
  component: () => (
    <CapabilityGuard capability="menu.read">
      <MenuPage />
    </CapabilityGuard>
  )
});

const adminIntegrationsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "integrations",
  component: () => (
    <CapabilityGuard capability="media.read">
      <IntegrationsPage />
    </CapabilityGuard>
  )
});

const adminSettingsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "settings",
  component: () => (
    <CapabilityGuard capability="settings.read">
      <SettingsOverviewPage />
    </CapabilityGuard>
  )
});

const adminSettingsSectionRoutes = settingsCategories.map((section) =>
  createRoute({
    getParentRoute: () => adminRoute,
    path: `settings/${section}`,
    component: () => (
      <CapabilityGuard capability="settings.read">
        <SettingsPage section={section} />
      </CapabilityGuard>
    )
  })
);

const adminUsersRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "users",
  component: () => (
    <CapabilityGuard capability="users.read-all">
      <UsersPage />
    </CapabilityGuard>
  )
});

const adminBackupRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "backup",
  component: () => (
    <CapabilityGuard anyOf={["backup.counts", "backup.download"]}>
      <BackupPage />
    </CapabilityGuard>
  )
});

const adminAccountSecurityRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "account/security",
  component: () => (
    <CapabilityGuard
      anyOf={["users.read-self", "auth.change-password-self", "auth.reauthenticate-self", "auth.mfa.manage-self"]}
    >
      <AccountSecurityPage />
    </CapabilityGuard>
  )
});

const routeTree = rootRoute.addChildren([
  publicLayoutRoute.addChildren([
    publicHomeRoute,
    publicDepartmentsRoute,
    publicNewsRoute,
    publicAnnouncementsRoute,
    publicAchievementsRoute,
    publicBlogRoute,
    publicDocumentsRoute,
    publicCalendarRoute,
    publicContactRoute,
    publicPrivacyPolicyRoute,
    publicCookiePolicyRoute,
    publicComplaintRoute,
    publicIta2569Route,
    publicSearchRoute,
    publicContentDetailRoute,
    publicOrganizationDetailRoute,
    publicPermalinkRoute
  ]),
  cmsAuthLayoutRoute.addChildren([
    loginRoute,
    activateAccountRoute,
    resetPasswordRoute,
    adminRoute.addChildren([
      adminDashboardRoute,
      adminSystemHealthRoute,
      adminContentRoute,
      adminContentNewRoute,
      adminContentEditRoute,
      adminOrganizationRoute,
      ...adminOrganizationChildRoutes,
      adminDocumentsRoute,
      adminCarouselRoute,
      adminExternalServicesRoute,
      adminMediaRoute,
      adminCalendarRoute,
      adminMenuRoute,
      adminIntegrationsRoute,
      adminSettingsRoute,
      ...adminSettingsSectionRoutes,
      adminUsersRoute,
      adminBackupRoute,
      adminAccountSecurityRoute
    ])
  ])
]);

export function createAppRouter({
  queryClient,
  documentMode = false,
  cspNonce,
  publicReadTransport
}: CreateAppRouterInput) {
  return createRouter({
    routeTree,
    context: { queryClient, documentMode, ...(publicReadTransport ? { publicReadTransport } : {}) },
    ssr: cspNonce ? { nonce: cspNonce } : undefined,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    dehydrate: () => dehydrateAppQueryClient(queryClient),
    hydrate: (dehydrated) => {
      hydrateAppQueryClient(queryClient, dehydrated);
    }
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}

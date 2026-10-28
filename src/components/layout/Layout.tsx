import { Navigate, Outlet } from 'react-router-dom';
import { useDeliveryItemsListener } from '@/hooks/useDeliveryItems';
import { useAuthStore }           from '@/store/authStore';
import { useTasks }               from '@/hooks/useTasks';
import { useProjects }            from '@/hooks/useProjects';
import { useUsers }               from '@/hooks/useUsers';
import { useSites }               from '@/hooks/useSites';
import { useVendors }             from '@/hooks/useVendors';
import { useAssignedSiteTasks }   from '@/hooks/useAssignedSiteTasks';
import { Header } from './Header';
import { BottomNav } from './BottomNav';
import { SideNav } from './SideNav';
import { OfflineBanner }           from '@/components/offline/OfflineBanner';
import { OfflineQueueProcessor }   from '@/components/offline/OfflineQueueProcessor';
import { SiteTaskQueueProcessor }  from '@/components/offline/SiteTaskQueueProcessor';
import { SurveyQueueProcessor }    from '@/components/survey/SurveyQueueProcessor';
import { SurveyPhotoUploader }     from '@/components/survey/SurveyPhotoUploader';

// Starts the single shared Firestore tasks listener for the whole session.
function TasksListener() {
  useTasks();
  return null;
}

// Starts the single shared Firestore projects listener for the whole session.
function ProjectsListener() {
  useProjects();
  return null;
}

// Starts the real-time users listener — admin + viewer sessions only.
// Field engineers never need the full user list.
function UsersListener() {
  useUsers();
  return null;
}

// Starts the real-time sites listener — admin + viewer sessions only.
function SitesListener() {
  useSites();
  return null;
}

// Starts the real-time vendors listener — admin + viewer sessions only.
// Settings curates the list, the Engineers page and Reports read it back.
function VendorsListener() {
  useVendors();
  return null;
}

// Listens to siteTasks assigned to the current user — field engineer sessions.
// Field engineers cannot see all siteTasks (security rules restrict reads to
// documents where assignedTo == their uid), so we keep this listener separate
// from the admin SitesListener above.
function AssignedSiteTasksListener() {
  useAssignedSiteTasks();
  return null;
}

function DeliveryItemsListener() {
  useDeliveryItemsListener();
  return null;
}

export function Layout() {
  const { currentUser, loading } = useAuthStore();

  // The read-only observer sees every site/user, unscoped, so it needs the
  // same two session-wide listeners the admin does — the Sites, Engineers,
  // Reports and dashboard-overview screens all read from those stores.
  const needsOrgWideStores =
    currentUser?.role === 'admin' || currentUser?.role === 'viewer';

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-brand-background">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-brand-blue border-t-transparent" />
      </div>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="min-h-screen bg-brand-background">
      {/* One listener wired here; Dashboard + Tasks read from taskStore */}
      <TasksListener />
      {/* One listener wired here; Projects page + Dashboard read from projectStore */}
      <ProjectsListener />
      <DeliveryItemsListener />
      {/* Users listener — admin + viewer; Team page reads from userStore */}
      {needsOrgWideStores && <UsersListener />}
      {/* Sites listener — admin + viewer; Sites page reads from siteStore */}
      {needsOrgWideStores && <SitesListener />}
      {/* Vendors listener — admin + viewer; Settings + Engineers read vendorStore */}
      {needsOrgWideStores && <VendorsListener />}
      {/*
       * Assigned site-tasks listener — ALL authenticated users.
       * Previously gated on role === 'field', but running for all users is safe:
       * the query is where('assignedTo', '==', uid) so admins with no assigned
       * siteTasks simply get an empty result. This ensures the listener always
       * mounts regardless of whatever role string is stored in the user doc.
       */}
      <AssignedSiteTasksListener />
      {/* Drains v2.1 IndexedDB queue when connection is restored */}
      <OfflineQueueProcessor />
      {/* Drains site-task IndexedDB queue when connection is restored */}
      <SiteTaskQueueProcessor />
      {/* Drains survey-submission IndexedDB queue when connection is restored */}
      <SurveyQueueProcessor />
      {/* Background photo uploader — field sessions only, and inert unless the
          admin switch is on. Admins never open its flag listener at all. */}
      {currentUser.role === 'field' && <SurveyPhotoUploader />}
      <Header />
      <SideNav />
      {/* Offline / syncing banner sits below the header */}
      <OfflineBanner />
      <main className="pb-16 md:ml-52 md:pb-0">
        <div className="p-4">
          <Outlet />
        </div>
      </main>
      <BottomNav />
    </div>
  );
}

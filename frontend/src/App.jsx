import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Database,
  Droplets,
  LayoutDashboard,
  LogOut,
  Package,
  PackagePlus,
  Settings,
} from 'lucide-react';
import { Heading, Skeleton, Text } from './components/atoms';
import { GlobalSearch } from './components/molecules';
import { AdminSidebar, AdminTopbar } from './components/organisms';
import { AdminTemplate } from './components/templates';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ConfirmProvider, useConfirm } from './context/ConfirmContext';
import { ToastProvider } from './context/ToastContext';
import { usePersistedState } from './hooks/usePersistedState';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { DashboardPage } from './pages/DashboardPage';
import { InventoryPage } from './pages/InventoryPage';
import { IssuesPage } from './pages/IssuesPage';
import { LoginPage } from './pages/LoginPage';
import { MastersPage } from './pages/MastersPage';
import { ReceivingPage } from './pages/ReceivingPage';
import { TransfersPage } from './pages/TransfersPage';
import { getInitials } from './utils/format';

const PAGE_TITLES = {
  dashboard: {
    title: 'Oil & Grease Operations Dashboard',
    subtitle: 'Monitor mining storage stock, heavy equipment consumption, and flowmeter continuity',
  },
  receiving: {
    title: 'Warehouse Receiving (Goods Receipt)',
    subtitle: 'Record incoming bulk, IBC tote, drum, and grease pail deliveries from suppliers by PO/DO',
  },
  issues: {
    title: 'Lubricant Issue to Equipment (Flowmeter)',
    subtitle: 'Lube Operator workflow — dispense oil and grease to heavy equipment using flowmeter totalizers',
  },
  transfers: {
    title: 'Inter-Storage Transfer (Flowmeter)',
    subtitle: 'Distribute oil and grease from Main Warehouse to Workshop Lube Bays and Mobile Lube Trucks via flowmeter',
  },
  inventory: {
    title: 'Stock Balances, Flowmeters & Stock Ledger',
    subtitle: 'Track live stock by storage, calibrate or swap flowmeters, and audit stock movements',
  },
  masters: {
    title: 'Mining Master Data',
    subtitle: 'Manage Storages/Warehouses, Flowmeters/Nozzles, Oil & Grease Products, Equipment, Suppliers, and Sites',
  },
  settings: {
    title: 'Roles, Permissions & Operators',
    subtitle: 'Configure dynamic RBAC permissions and default storage assignments for Lube Operators',
  },
};

function AuthenticatedShell() {
  const { user, logout, hasPermission } = useAuth();
  const confirm = useConfirm();

  const canDashboard = hasPermission('dashboard:view');
  const canReceiving = hasPermission('receiving:view');
  const canIssue = hasPermission('issue:view');
  const canTransfer = hasPermission('transfer:view');
  const canInventory = hasPermission('inventory:view');
  const canMasters = hasPermission('master:manage');
  const canSettings = hasPermission('rbac:manage');

  // If user is an Operator Lube (can create issue, cannot manage RBAC/receiving), land straight on Flowmeter Issue!
  const isFieldOperator = hasPermission('issue:create') && !hasPermission('receiving:create') && !canSettings;
  const defaultTab = isFieldOperator
    ? 'issues'
    : canDashboard
      ? 'dashboard'
      : canIssue
        ? 'issues'
        : canReceiving
          ? 'receiving'
          : 'inventory';

  const [activeTab, setActiveTab] = usePersistedState('active_tab', defaultTab, 'tab');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [jumpSearch, setJumpSearch] = useState({ tab: '', term: '', subTab: '', nonce: 0 });

  useEffect(() => {
    const allowed = new Set();
    if (canDashboard) allowed.add('dashboard');
    if (canReceiving) allowed.add('receiving');
    if (canIssue) allowed.add('issues');
    if (canTransfer) allowed.add('transfers');
    if (canInventory) allowed.add('inventory');
    if (canMasters) allowed.add('masters');
    if (canSettings) allowed.add('settings');

    if (allowed.size > 0 && !allowed.has(activeTab)) {
      setActiveTab(defaultTab);
    }
  }, [
    activeTab,
    canDashboard,
    canReceiving,
    canIssue,
    canTransfer,
    canInventory,
    canMasters,
    canSettings,
    defaultTab,
    setActiveTab,
  ]);

  const handleGlobalSearchSelect = (targetTab, searchTerm) => {
    setActiveTab(targetTab);
    setJumpSearch({ tab: targetTab, term: searchTerm, subTab: '', nonce: Date.now() });
  };

  const handleOpenFlowmeterSwap = () => {
    setActiveTab('inventory');
    setJumpSearch({ tab: 'inventory', term: '', subTab: 'flowmeters', nonce: Date.now() });
  };

  const handleLogout = async () => {
    const ok = await confirm({
      title: 'Sign Out of Workspace?',
      message: 'Are you sure you want to sign out of your LubeFlow account?',
      confirmLabel: 'Sign Out',
      variant: 'danger',
    });
    if (ok) logout();
  };

  const sidebarGroups = useMemo(() => {
    const opsItems = [];
    if (canDashboard) opsItems.push({ key: 'dashboard', label: 'Analytics Dashboard', icon: LayoutDashboard });
    if (canReceiving) opsItems.push({ key: 'receiving', label: 'Warehouse Receiving', icon: PackagePlus });
    if (canIssue) opsItems.push({ key: 'issues', label: 'Flowmeter Issues', icon: Droplets });
    if (canTransfer) opsItems.push({ key: 'transfers', label: 'Storage Transfers', icon: ArrowLeftRight });
    if (canInventory) opsItems.push({ key: 'inventory', label: 'Stock & Flowmeters', icon: Package });

    const sysItems = [];
    if (canMasters) sysItems.push({ key: 'masters', label: 'Master Data', icon: Database });
    if (canSettings) sysItems.push({ key: 'settings', label: 'Roles & Operators', icon: Settings });
    sysItems.push({ key: 'logout', label: 'Sign Out', icon: LogOut });

    return [
      { title: 'Oil & Grease Operations', items: opsItems },
      { title: 'System & Masters', items: sysItems },
    ];
  }, [canDashboard, canReceiving, canIssue, canTransfer, canInventory, canMasters, canSettings]);

  const handleNavSelect = (key) => {
    if (key === 'logout') {
      handleLogout();
      return;
    }
    setActiveTab(key);
  };

  const primaryAction = hasPermission('issue:create')
    ? { label: 'New Issue', target: 'issues' }
    : hasPermission('receiving:create')
      ? { label: 'New Receipt (GR)', target: 'receiving' }
      : { label: 'Stock & Meters', target: 'inventory' };

  const meta = PAGE_TITLES[activeTab] || PAGE_TITLES.dashboard;

  return (
    <AdminTemplate
      sidebar={
        <AdminSidebar
          brandName="LubeFlow"
          groups={sidebarGroups}
          activeKey={activeTab}
          onSelect={handleNavSelect}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          user={{
            initials: getInitials(user.full_name),
            name: user.full_name,
            role: (user.roles || []).map((r) => r.name).join(', ') || 'Operator',
          }}
        />
      }
      topbar={
        <AdminTopbar
          searchSlot={<GlobalSearch onSelectResult={handleGlobalSearchSelect} />}
          primaryActionLabel={primaryAction.label}
          onPrimaryAction={() => setActiveTab(primaryAction.target)}
          onNotificationClick={() => setActiveTab('inventory')}
          hasUnreadNotifications={false}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />
      }
      pageHeader={
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Heading as="h1" size="lg">
              {meta.title}
            </Heading>
            <Text size="sm" tone="muted" className="mt-0.5">
              {meta.subtitle}
            </Text>
          </div>
        </div>
      }
    >
      <div key={activeTab} className="page-enter">
        {activeTab === 'dashboard' && <DashboardPage onNavigate={setActiveTab} />}
        {activeTab === 'receiving' && (
          <ReceivingPage
            initialSearch={jumpSearch.tab === 'receiving' ? jumpSearch.term : ''}
            searchNonce={jumpSearch.tab === 'receiving' ? jumpSearch.nonce : 0}
          />
        )}
        {activeTab === 'issues' && (
          <IssuesPage
            initialSearch={jumpSearch.tab === 'issues' ? jumpSearch.term : ''}
            searchNonce={jumpSearch.tab === 'issues' ? jumpSearch.nonce : 0}
            onOpenFlowmeterSwap={handleOpenFlowmeterSwap}
          />
        )}
        {activeTab === 'transfers' && (
          <TransfersPage
            initialSearch={jumpSearch.tab === 'transfers' ? jumpSearch.term : ''}
            searchNonce={jumpSearch.tab === 'transfers' ? jumpSearch.nonce : 0}
            onOpenFlowmeterSwap={handleOpenFlowmeterSwap}
          />
        )}
        {activeTab === 'inventory' && (
          <InventoryPage
            initialSearch={jumpSearch.tab === 'inventory' ? jumpSearch.term : ''}
            initialSubTab={jumpSearch.tab === 'inventory' ? jumpSearch.subTab : ''}
            searchNonce={jumpSearch.tab === 'inventory' ? jumpSearch.nonce : 0}
          />
        )}
        {activeTab === 'masters' && <MastersPage />}
        {activeTab === 'settings' && <AdminSettingsPage />}
      </div>
    </AdminTemplate>
  );
}

function AppGate() {
  const { isAuthenticated, initializing } = useAuth();
  if (initializing) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <div className="w-full max-w-[360px] bg-surface shadow-sm p-6 flex flex-col gap-3">
          <Skeleton className="h-6 w-36" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    );
  }
  return isAuthenticated ? <AuthenticatedShell /> : <LoginPage />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <ConfirmProvider>
            <AppGate />
          </ConfirmProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

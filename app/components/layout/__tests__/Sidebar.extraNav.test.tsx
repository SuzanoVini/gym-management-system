import { render, screen } from '@testing-library/react';
import { Bus } from 'lucide-react';
import Sidebar from '@/components/layout/Sidebar';
import { useAuth } from '@/components/providers/AuthProvider';
import { useSidebarStore } from '@/store/useSidebarStore';

jest.mock('@/components/providers/AuthProvider');
jest.mock('@/store/useSidebarStore');
jest.mock('@/components/layout/ProfileSection', () => () => null);
jest.mock('@/components/layout/extraNav', () => ({
  EXTRA_NAV_LINKS: [{ id: 'extra', label: 'Extra Section', icon: Bus, route: '/extra' }],
}));

const mockUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockUseSidebarStore = useSidebarStore as jest.MockedFunction<typeof useSidebarStore>;

function renderAs(isOwner: boolean) {
  mockUseAuth.mockReturnValue({ user: null, isOwner, loading: false, signOut: jest.fn() });
  mockUseSidebarStore.mockReturnValue({ isOpen: true, closeSidebar: jest.fn() } as never);
  render(<Sidebar activeTab="overview" setActiveTab={jest.fn()} />);
}

describe('Sidebar extra links', () => {
  it('shows extra links to owners', () => {
    renderAs(true);
    expect(screen.getByRole('button', { name: 'Extra Section' })).toBeInTheDocument();
  });

  it('hides extra links from staff', () => {
    renderAs(false);
    expect(screen.queryByRole('button', { name: 'Extra Section' })).not.toBeInTheDocument();
  });
});

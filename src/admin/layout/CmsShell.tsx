import { ReactNode, useState } from "react";
import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import AppBar from "@mui/material/AppBar";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import Collapse from "@mui/material/Collapse";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Stack from "@mui/material/Stack";
import Toolbar from "@mui/material/Toolbar";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import { designTokens } from "../../design-system/tokens";
import ArticleOutlinedIcon from "@mui/icons-material/ArticleOutlined";
import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import CorporateFareOutlinedIcon from "@mui/icons-material/CorporateFareOutlined";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import AppsOutlinedIcon from "@mui/icons-material/AppsOutlined";
import BackupOutlinedIcon from "@mui/icons-material/BackupOutlined";
import CloudSyncOutlinedIcon from "@mui/icons-material/CloudSyncOutlined";
import DashboardOutlinedIcon from "@mui/icons-material/DashboardOutlined";
import DescriptionOutlinedIcon from "@mui/icons-material/DescriptionOutlined";
import EventAvailableOutlinedIcon from "@mui/icons-material/EventAvailableOutlined";
import LogoutOutlinedIcon from "@mui/icons-material/LogoutOutlined";
import MenuOutlinedIcon from "@mui/icons-material/MenuOutlined";
import PermMediaOutlinedIcon from "@mui/icons-material/PermMediaOutlined";
import ManageAccountsOutlinedIcon from "@mui/icons-material/ManageAccountsOutlined";
import SecurityOutlinedIcon from "@mui/icons-material/SecurityOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import ViewCarouselOutlinedIcon from "@mui/icons-material/ViewCarouselOutlined";
import { getCmsSiteName, projectSettings } from "../../config/projectSettings";
import { useAuth } from "../../context/authSessionContext";
import { hasAnyCmsCapability, type CmsCapability } from "../../features/cms-auth";
import { appSwal } from "../../utils/swal";
import { settingsNavigation } from "../pages/settings/settingsSections";

const drawerWidth = 280;

type AdminPath =
  | "/admin"
  | "/admin/system-health"
  | "/admin/carousel"
  | "/admin/external-services"
  | "/admin/content"
  | "/admin/organization"
  | "/admin/organization/units"
  | "/admin/organization/personnel"
  | "/admin/organization/positions"
  | "/admin/organization/assignments"
  | "/admin/organization/charts"
  | "/admin/documents"
  | "/admin/media"
  | "/admin/calendar"
  | "/admin/menus"
  | "/admin/integrations"
  | "/admin/users"
  | "/admin/backup"
  | "/admin/settings"
  | "/admin/settings/general"
  | "/admin/settings/homepage"
  | "/admin/settings/leadership"
  | "/admin/settings/footer"
  | "/admin/settings/appearance"
  | "/admin/settings/visitors"
  | "/admin/settings/social"
  | "/admin/settings/access"
  | "/admin/account/security";

interface NavItem {
  label: string;
  to: AdminPath;
  icon: ReactNode;
  capabilities: readonly CmsCapability[];
}

const organizationSubmenu: Pick<NavItem, "label" | "to">[] = [
  { label: "ภาพรวม", to: "/admin/organization" },
  { label: "หน่วยงาน", to: "/admin/organization/units" },
  { label: "บุคลากร", to: "/admin/organization/personnel" },
  { label: "ตำแหน่ง", to: "/admin/organization/positions" },
  { label: "มอบหมายหน้าที่", to: "/admin/organization/assignments" },
  { label: "จัดผังองค์กร", to: "/admin/organization/charts" }
];

const settingsSubmenu: Pick<NavItem, "label" | "to">[] = [
  { label: "ภาพรวม", to: "/admin/settings" },
  ...settingsNavigation.map((item) => ({
    label: item.label,
    to: `/admin/settings/${item.id}` as AdminPath
  }))
];

const navItems: NavItem[] = [
  { label: "แดชบอร์ด", to: "/admin", icon: <DashboardOutlinedIcon />, capabilities: ["dashboard.read"] },
  {
    label: "สถานะระบบ",
    to: "/admin/system-health",
    icon: <CloudSyncOutlinedIcon />,
    capabilities: ["dashboard.read"]
  },
  { label: "เนื้อหา", to: "/admin/content", icon: <ArticleOutlinedIcon />, capabilities: ["content.read"] },
  {
    label: "องค์กร",
    to: "/admin/organization",
    icon: <CorporateFareOutlinedIcon />,
    capabilities: ["organization.read"]
  },
  {
    label: "เอกสารเผยแพร่",
    to: "/admin/documents",
    icon: <DescriptionOutlinedIcon />,
    capabilities: ["documents.read"]
  },
  {
    label: "สไลด์หน้าแรก",
    to: "/admin/carousel",
    icon: <ViewCarouselOutlinedIcon />,
    capabilities: ["carousel.read"]
  },
  {
    label: "E-Service",
    to: "/admin/external-services",
    icon: <AppsOutlinedIcon />,
    capabilities: ["external-services.read"]
  },
  { label: "สื่อ", to: "/admin/media", icon: <PermMediaOutlinedIcon />, capabilities: ["media.read"] },
  { label: "ปฏิทิน", to: "/admin/calendar", icon: <EventAvailableOutlinedIcon />, capabilities: ["events.read"] },
  { label: "เมนู", to: "/admin/menus", icon: <AccountTreeOutlinedIcon />, capabilities: ["menu.read"] },
  {
    label: "ผู้ใช้งาน",
    to: "/admin/users",
    icon: <ManageAccountsOutlinedIcon />,
    capabilities: ["users.read-all"]
  },
  {
    label: "สำรองข้อมูล",
    to: "/admin/backup",
    icon: <BackupOutlinedIcon />,
    capabilities: ["backup.counts", "backup.download"]
  },
  {
    label: "การเชื่อมต่อ",
    to: "/admin/integrations",
    icon: <CloudSyncOutlinedIcon />,
    capabilities: ["media.read"]
  },
  { label: "ตั้งค่า", to: "/admin/settings", icon: <SettingsOutlinedIcon />, capabilities: ["settings.read"] },
  {
    label: "ความปลอดภัยบัญชี",
    to: "/admin/account/security",
    icon: <SecurityOutlinedIcon />,
    capabilities: ["users.read-self", "auth.change-password-self", "auth.reauthenticate-self", "auth.mfa.manage-self"]
  }
];

export default function CmsShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [organizationExpanded, setOrganizationExpanded] = useState<boolean | null>(null);
  const [settingsExpanded, setSettingsExpanded] = useState<boolean | null>(null);
  const theme = useTheme();
  const isDesktop = useMediaQuery(theme.breakpoints.up("lg"));
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { capabilities, session, logout } = useAuth();
  const visibleNavItems = navItems.filter((item) => hasAnyCmsCapability(capabilities, item.capabilities));
  const organizationActive = pathname === "/admin/organization" || pathname.startsWith("/admin/organization/");
  const organizationOpen = organizationExpanded ?? organizationActive;
  const settingsActive = pathname === "/admin/settings" || pathname.startsWith("/admin/settings/");
  const settingsOpen = settingsExpanded ?? settingsActive;
  const permissionLabel = capabilities.some((capability) => !capability.endsWith(".read"))
    ? "สิทธิ์การจัดการกำหนดโดยเซิร์ฟเวอร์"
    : "สิทธิ์อ่านข้อมูลกำหนดโดยเซิร์ฟเวอร์";

  function handleNavigate(to: AdminPath) {
    void navigate({ to });
    setMobileOpen(false);
  }

  async function handleLogout() {
    const result = await appSwal.fire({
      title: "ออกจากระบบ?",
      text: "ต้องการออกจากระบบผู้ดูแลเว็บไซต์หรือไม่",
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "ออกจากระบบ",
      cancelButtonText: "ยกเลิก"
    });

    if (!result.isConfirmed) {
      return;
    }

    try {
      await logout();
    } catch {
      await appSwal.fire({
        icon: "warning",
        title: "ออกจากระบบในอุปกรณ์นี้แล้ว",
        text: "ไม่สามารถยืนยันการออกจากระบบได้ กรุณาเข้าสู่ระบบใหม่ก่อนใช้งานครั้งถัดไป",
        confirmButtonText: "ตกลง"
      });
    } finally {
      void navigate({ to: "/login", replace: true });
    }
  }

  const drawer = (
    <Stack sx={{ height: "100%" }}>
      <Stack
        direction="row"
        spacing={1.5}
        sx={{
          alignItems: "center",
          p: 2.5
        }}
      >
        <Box
          component="img"
          src={projectSettings.site.logoPath}
          alt={projectSettings.site.logoAlt}
          sx={{ width: 46, height: 46, flex: "0 0 auto", objectFit: "contain" }}
        />
        <Box>
          <Typography variant="h3" sx={{ fontSize: "1.05rem" }}>
            {getCmsSiteName()}
          </Typography>
          <Typography
            variant="body2"
            sx={{
              color: "text.secondary"
            }}
          >
            ระบบบริหารจัดการเนื้อหา
          </Typography>
        </Box>
      </Stack>
      <Divider />
      <List sx={{ px: 1.5, py: 2 }}>
        {visibleNavItems.map((item) => {
          const selected = item.to === "/admin" ? pathname === item.to : pathname.startsWith(item.to);

          if (item.to === "/admin/organization") {
            return (
              <Box key={item.to}>
                <ListItemButton
                  selected={organizationActive}
                  aria-expanded={organizationOpen}
                  aria-controls="organization-management-submenu"
                  onClick={() => setOrganizationExpanded(!organizationOpen)}
                  sx={{ minHeight: 48, mb: 0.5, borderRadius: designTokens.radius.medium }}
                >
                  <ListItemIcon sx={{ color: "inherit", minWidth: 40 }}>{item.icon}</ListItemIcon>
                  <ListItemText primary={item.label} />
                  {organizationOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                </ListItemButton>
                <Collapse in={organizationOpen} timeout="auto" unmountOnExit>
                  <List id="organization-management-submenu" disablePadding aria-label="เมนูย่อยองค์กร">
                    {organizationSubmenu.map((child) => (
                      <ListItemButton
                        key={child.to}
                        selected={pathname === child.to}
                        aria-current={pathname === child.to ? "page" : undefined}
                        onClick={() => handleNavigate(child.to)}
                        sx={{ pl: 6, minHeight: 44, mb: 0.25, borderRadius: designTokens.radius.medium }}
                      >
                        <ListItemText primary={child.label} />
                      </ListItemButton>
                    ))}
                  </List>
                </Collapse>
              </Box>
            );
          }

          if (item.to === "/admin/settings") {
            return (
              <Box key={item.to}>
                <ListItemButton
                  selected={settingsActive}
                  aria-expanded={settingsOpen}
                  aria-controls="admin-settings-submenu"
                  onClick={() => setSettingsExpanded(!settingsOpen)}
                  sx={{ minHeight: 48, mb: 0.5, borderRadius: designTokens.radius.medium }}
                >
                  <ListItemIcon sx={{ color: "inherit", minWidth: 40 }}>{item.icon}</ListItemIcon>
                  <ListItemText primary={item.label} />
                  {settingsOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                </ListItemButton>
                <Collapse in={settingsOpen} timeout="auto" unmountOnExit>
                  <List id="admin-settings-submenu" disablePadding aria-label="เมนูย่อยการตั้งค่า">
                    {settingsSubmenu.map((child) => (
                      <ListItemButton
                        key={child.to}
                        selected={pathname === child.to}
                        onClick={() => handleNavigate(child.to)}
                        sx={{ pl: 6, minHeight: 44, mb: 0.25, borderRadius: designTokens.radius.medium }}
                      >
                        <ListItemText primary={child.label} />
                      </ListItemButton>
                    ))}
                  </List>
                </Collapse>
              </Box>
            );
          }

          return (
            <ListItemButton
              key={item.to}
              selected={selected}
              onClick={() => handleNavigate(item.to)}
              sx={{
                minHeight: 48,
                mb: 0.5,
                borderRadius: designTokens.radius.medium,
                "&.Mui-selected": {
                  color: "primary.main",
                  backgroundColor: "primary.light"
                }
              }}
            >
              <ListItemIcon sx={{ color: "inherit", minWidth: 40 }}>{item.icon}</ListItemIcon>
              <ListItemText primary={item.label} />
            </ListItemButton>
          );
        })}
      </List>
      <Box sx={{ flex: 1 }} />
      <Divider />
      <Stack
        direction="row"
        spacing={1.5}
        sx={{
          alignItems: "flex-start",
          p: 2
        }}
      >
        <Avatar sx={{ bgcolor: "secondary.main", color: "secondary.contrastText" }}>
          {session?.user.name.slice(0, 1) ?? "A"}
        </Avatar>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="subtitle2" noWrap>
            {session?.user.name}
          </Typography>
          <Typography
            variant="body2"
            noWrap
            sx={{
              color: "text.secondary"
            }}
          >
            {session?.user.email}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              color: "text.secondary",
              display: "block"
            }}
          >
            {session?.user.role}
            {session?.user.isRoot ? " · Root" : ""}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              color: "text.secondary",
              display: "block"
            }}
          >
            {permissionLabel}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              color: "text.secondary",
              display: "block"
            }}
          >
            รหัสผ่านล่าสุด: {session?.user.recentPasswordAuthentication ? "ยืนยันแล้ว" : "ต้องยืนยันใหม่"}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              color: "text.secondary",
              display: "block"
            }}
          >
            MFA ล่าสุด: {session?.user.recentMfaAuthentication ? "ยืนยันแล้ว" : "ยังไม่ยืนยัน"}
          </Typography>
        </Box>
        <Tooltip title="ออกจากระบบ">
          <IconButton aria-label="ออกจากระบบ" onClick={() => void handleLogout()}>
            <LogoutOutlinedIcon />
          </IconButton>
        </Tooltip>
      </Stack>
    </Stack>
  );

  return (
    <Box sx={{ display: "flex", minHeight: "100vh" }} className="rcat-admin-page">
      <AppBar
        position="fixed"
        color="inherit"
        elevation={0}
        sx={{
          width: { lg: `calc(100% - ${drawerWidth}px)` },
          ml: { lg: `${drawerWidth}px` },
          borderBottom: "1px solid",
          borderColor: "divider"
        }}
      >
        <Toolbar>
          {!isDesktop && (
            <IconButton aria-label="เปิดเมนูนำทาง" edge="start" onClick={() => setMobileOpen(true)} sx={{ mr: 1 }}>
              <MenuOutlinedIcon />
            </IconButton>
          )}
          <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
            ระบบจัดการเว็บไซต์
          </Typography>
          <Box sx={{ flex: 1 }} />
        </Toolbar>
      </AppBar>
      <Box component="nav" sx={{ width: { lg: drawerWidth }, flexShrink: { lg: 0 } }}>
        <Drawer
          variant={isDesktop ? "permanent" : "temporary"}
          open={isDesktop || mobileOpen}
          onClose={() => setMobileOpen(false)}
          ModalProps={{ keepMounted: true }}
          sx={{
            "& .MuiDrawer-paper": {
              width: drawerWidth,
              borderRight: "1px solid",
              borderColor: "divider"
            }
          }}
        >
          {drawer}
        </Drawer>
      </Box>
      <Box
        component="main"
        className="mx-auto max-w-[1600px]"
        sx={{
          flexGrow: 1,
          width: { lg: `calc(100% - ${drawerWidth}px)` },
          minWidth: 0,
          minHeight: "100vh",
          pt: 11,
          px: { xs: 2, sm: 3, lg: 4 },
          pb: 5
        }}
      >
        <Outlet />
      </Box>
    </Box>
  );
}

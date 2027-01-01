"use client";
import React, { useEffect, useState } from "react";
import { Sidebar, SidebarBody, SidebarLink } from "@/components/ui/sidebar";
import {
  IconArrowLeft,
  IconBrandTabler,
  IconCalendarDue,
  IconDeviceDesktopAnalytics,
  IconDiabolo,
  IconPhoneCall,
  IconSettings,
  IconUserBolt,
  IconWorldWww,
  IconCreditCard,
  IconAdjustments,
  IconDeviceMobileMessage,
  IconChartBar,
  IconForbid,
  IconSparkles,
  IconMessages,
} from "@tabler/icons-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@clerk/nextjs";
import { useQuery, useMutation, useAction } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useRouter, usePathname } from "next/navigation";
import LogoutModal from "@/components/ui/logout-modal";
import CompleteProfileModal from "@/components/ui/complete-profile-modal";
import WebsiteMain from "@/app/_components/website/website";
import DashboardMain from "@/app/_components/dashboard/dashboard";
import { Logo } from "@/components/ui/logo";
import { Store } from "lucide-react";
import StoreMain from "@/app/_components/store/store";
import UsersMain from "@/app/_components/users/users";
import SubscriptionMain from "@/app/_components/subscriptions/subscriptions";
import USSD_DialerMain from "@/app/_components/ussd_dialer";
import SchedulerMain from "@/app/_components/scheduler";
import BlacklistMain from "@/app/_components/blacklist";
import BulkSmsMain from "@/app/_components/bulk_sms/BulkSmsMain";
import PromoSmsMain from "@/app/_components/promo_sms/PromoSmsMain";
import SettingsMain from "@/app/_components/settings";
import StatisticsMain from "@/app/_components/statistics";
// import ConvexMigration from "@/app/_components/migration";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TransactionsMain } from "@/app/_components/transactions/transactions";
import BalanceBar from "@/app/_components/balance/BalanceBar";
import PatternOffersMain from "@/app/_components/pattern_offers/PatternOffersMain";
import SmartOffersMain from "@/app/_components/smart_offers/SmartOffersMain";
import SafAppOffersMain from "@/app/_components/safapp_offers/SafAppOffersMain";
import RevenueMain from "@/app/_components/revenue/RevenueMain";
import AppConfigMain from "@/app/_components/app_config/AppConfigMain";
import AirtimePartnerMain from "@/app/_components/airtime_partner/AirtimePartnerMain";
import { IconCurrencyDollar, IconAppWindow, IconHelpCircle, IconCoin, IconDeviceMobile } from "@tabler/icons-react";
import HelpMain from "@/app/_components/help/HelpMain";
import TokenBundlesMain from "@/app/_components/token_bundles/TokenBundlesMain";
// import DownloadMain from "@/app/_components/download/DownloadMain";

export default function Dashboard() {
  const router = useRouter();
  const pathname = usePathname();
  const userId = pathname.split("/").pop() || "skip";

  const [navItem, setnavItem] = useState("");
  const [accordionValue, setAccordionValue] = useState<string | undefined>(
    undefined
  );
  const { signOut } = useAuth();

  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [phoneModalError, setPhoneModalError] = useState<string | null>(null);
  const [pendingPhone, setPendingPhone] = useState("");
  const updateAgentNumber = useMutation(api.users.updateAgentNumber);
  const sendPhoneOtp = useAction(api.actions.phoneVerification.sendPhoneVerificationOtp);
  const verifyPhoneOtp = useMutation(api.features.otps.verifyOtp);
  const [isModalOpen, setModalOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const navInitialized = React.useRef(false);

  useEffect(() => {
    if (!userId) {
      router.push("/sign-in");
    }
  }, [userId, router]);

  const dbUser = useQuery(api.users.getUserById, { userId });

  // ── Phone profiles (multi-phone support) ─────────────────────────────────
  const phoneProfiles = useQuery(
    api.features.phoneProfiles.getProfilesByOwner,
    userId !== "skip" ? { ownerId: userId } : "skip"
  );
  const getOrCreateProfile = useMutation(api.features.phoneProfiles.getOrCreateProfile);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);

  // Fetch selected profile's user record for its own subscription data
  const activeProfileIdEarly = selectedProfileId ?? userId;
  const selectedProfilePhone = phoneProfiles?.find(
    (p) => p.profileId === selectedProfileId
  )?.phoneNumber;
  // The account's first number (top of the list) is always the user's own account — never looked
  // up, so an old profile ID or a changed phone can't make the user's own subscription vanish.
  const isOwnNumber =
    activeProfileIdEarly === userId ||
    (activeProfileIdEarly === phoneProfiles?.[0]?.profileId &&
      phoneProfiles?.[0]?.ownerId === userId);
  const selectedProfileUser = useQuery(
    api.users.getUserForProfile,
    !isOwnNumber && activeProfileIdEarly !== null
      ? { profileId: activeProfileIdEarly, phoneNumber: selectedProfilePhone }
      : "skip"
  );

  // Auto-migrate existing users: if no profiles exist but user has a phone number, create one
  useEffect(() => {
    if (
      phoneProfiles !== undefined &&
      phoneProfiles.length === 0 &&
      dbUser?.phoneNumber &&
      userId !== "skip"
    ) {
      getOrCreateProfile({
        ownerId: userId,
        phoneNumber: dbUser.phoneNumber,
        displayName: "Main",
      }).catch(() => {});
    }
  }, [phoneProfiles, dbUser?.phoneNumber]);

  // Auto-select first profile when profiles load, and reset if selected profile was removed
  useEffect(() => {
    if (!phoneProfiles || phoneProfiles.length === 0) return;
    const exists = phoneProfiles.some((p) => p.profileId === selectedProfileId);
    if (!selectedProfileId || !exists) {
      setSelectedProfileId(phoneProfiles[0].profileId);
    }
  }, [phoneProfiles]);

  // ── Web session guard ─────────────────────────────────────────────────────
  const registerWebSession = useMutation(api.users.registerWebSession);
  const liveWebToken = useQuery(
    api.users.getWebSessionToken,
    userId !== "skip" ? { userId } : "skip"
  );

  useEffect(() => {
    if (userId === "skip") return;
    const stored = localStorage.getItem("wsToken");
    if (!stored) {
      // First login on this browser — register a new session
      registerWebSession({ userId }).then((res: any) => {
        if (res?.token) localStorage.setItem("wsToken", res.token);
      });
    }
  }, [userId]);

  useEffect(() => {
    if (!liveWebToken) return;
    const stored = localStorage.getItem("wsToken");
    if (stored && stored !== liveWebToken) {
      // Another browser logged in — kick this one out
      localStorage.removeItem("wsToken");
      signOut().then(() => router.push("/sign-in?reason=session_replaced"));
    }
  }, [liveWebToken]);
  // ─────────────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (dbUser === null) {
      router.push("/sign-in");
    }
    if (dbUser !== null && dbUser !== undefined) {
      if (!navInitialized.current) {
        navInitialized.current = true;
        // Token Subscription — a token balance is an equally valid reason to land on
        // Transactions instead of being pushed to the Subscription tab. See project_token_subscription_feature.
        if (dbUser.isSubscribed || (dbUser.tokenBalance ?? 0) > 0) {
          setnavItem("Transactions");
        } else {
          setnavItem("Subscription");
        }
      }

      // Show phone number prompt if missing
      if (!dbUser.phoneNumber) {
        setShowPhoneModal(true);
      }
    }
  }, [dbUser, router]);

  const handleSendOtp = async (phoneNumber: string) => {
    setIsSendingOtp(true);
    setPhoneModalError(null);
    try {
      const result = await sendPhoneOtp({ phoneNumber: phoneNumber.trim(), userId });
      if (result.success) {
        setPendingPhone(phoneNumber.trim());
        setPhoneOtpSent(true);
      } else {
        setPhoneModalError(result.message ?? "Failed to send OTP.");
      }
    } catch {
      setPhoneModalError("Failed to send OTP. Please try again.");
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleVerifyOtp = async (otp: string) => {
    setIsVerifyingOtp(true);
    setPhoneModalError(null);
    try {
      const result = await verifyPhoneOtp({ otpCode: otp, phoneNumber: pendingPhone });
      if (result.success) {
        await updateAgentNumber({ userId, phoneNumber: pendingPhone });
        setShowPhoneModal(false);
      } else {
        setPhoneModalError(result.message ?? "Invalid code. Please try again.");
      }
    } catch {
      setPhoneModalError("Verification failed. Please try again.");
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  if (!userId || dbUser == undefined || dbUser == null) {
    return null;
  }

  if (showPhoneModal) {
    return (
      <CompleteProfileModal
        isOpen={true}
        isSending={isSendingOtp}
        isVerifying={isVerifyingOtp}
        otpSent={phoneOtpSent}
        errorMessage={phoneModalError}
        onSendOtp={handleSendOtp}
        onVerifyOtp={handleVerifyOtp}
        onBackToPhone={() => { setPhoneOtpSent(false); setPhoneModalError(null); }}
      />
    );
  }

  const handleLogout = async () => {
    setModalOpen(false);
    localStorage.removeItem("wsToken");
    try {
      await signOut();
    } catch (error) {
      console.error("Logout failed:", error);
    }
    window.location.href = "/sign-in";
  };

  const appLinks = [
    {
      label: "Help",
      href: "#",
      icon: (
        <IconHelpCircle className="text-sky-500 h-5 w-5 flex-shrink-0" />
      ),
    },
  ];

  const generalLinks = [
    {
      label: "Subscription",
      href: "#",
      icon: (
        <IconDiabolo className="text-violet-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Transactions",
      href: "#",
      icon: (
        <IconCreditCard className="text-emerald-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "USSD Dialer",
      href: "#",
      icon: (
        <IconPhoneCall className="text-blue-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    // {
    //   label: "Scheduler",
    //   href: "#",
    //   icon: (
    //     <IconCalendarDue className="text-neutral-700 dark:text-neutral-200 h-5 w-5 flex-shrink-0" />
    //   ),
    // },
    {
      label: "Store",
      href: "#",
      icon: (
        <Store className="text-orange-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Offers",
      href: "#",
      icon: (
        <IconWorldWww className="text-cyan-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Smart Offers",
      href: "#",
      icon: (
        <IconSparkles className="text-fuchsia-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Statistics",
      href: "#",
      icon: (
        <IconChartBar className="text-amber-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Blacklist",
      href: "#",
      icon: (
        <IconForbid className="text-red-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Bulk SMS",
      href: "#",
      icon: (
        <IconMessages className="text-teal-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Settings",
      href: "#",
      icon: (
        <IconSettings className="text-slate-500 h-5 w-5 flex-shrink-0" />
      ),
    },
  ];

  const adminLinks = [
    {
      label: "Dashboard",
      href: "#",
      icon: (
        <IconBrandTabler className="text-indigo-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Users",
      href: "#",
      icon: (
        <IconUserBolt className="text-pink-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Promo SMS",
      href: "#",
      icon: (
        <IconDeviceMobileMessage className="text-teal-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    //     {
    //       label: "Data Migration",
    //       href: "#",
    //       icon: (
    //         <IconDeviceDesktopAnalytics className="text-orange-400 h-5 w-5 flex-shrink-0" />
    //       ),
    //     },
    {
      label: "Pattern Offers",
      href: "#",
      icon: (
        <IconAdjustments className="text-purple-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "SafApp Offers",
      href: "#",
      icon: (
        <IconPhoneCall className="text-cyan-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Revenue",
      href: "#",
      icon: (
        <IconCurrencyDollar className="text-green-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "App Config",
      href: "#",
      icon: (
        <IconAppWindow className="text-rose-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Airtime Partner",
      href: "#",
      icon: (
        <IconDeviceMobile className="text-emerald-500 h-5 w-5 flex-shrink-0" />
      ),
    },
    {
      label: "Token Bundles",
      href: "#",
      icon: (
        <IconCoin className="text-amber-500 h-5 w-5 flex-shrink-0" />
      ),
    },
  ];

  // The selected number's real user record: own number -> dbUser; another number -> looked up by
  // its profile ID or phone number. undefined = still loading, null = no user attached to it.
  // Never falls back to the main account's subscription for another number.
  const profileUser = isOwnNumber ? dbUser : selectedProfileUser;
  const isSubscribed = profileUser?.isSubscribed ?? false;
  // Token Subscription — a token balance is an equally valid reason to keep the sidebar
  // tabs unlocked once the days-subscription is invalid/absent, mirroring the app's
  // Navigation.kt (isSubscriptionValid() || hasTokenBalance()) and this site's own
  // subscriptions.tsx badge logic. See project_token_subscription_feature.
  const hasTokenBalance =
    (profileUser?.tokenBalance ?? 0) > 0;
  const hasAccess = isSubscribed || hasTokenBalance;
  const isAdmin = dbUser?.isAdmin ?? false;

  // effectiveUser — uses selectedProfileId as the data key for all components
  const activeProfileId = selectedProfileId ?? userId;

  const effectiveUser = {
    ...dbUser,
    userId: activeProfileId,
    isSubscribed: profileUser?.isSubscribed,
    subscriptionEnds: profileUser?.subscriptionEnds,
    subscriptionId: profileUser?.subscriptionId,
    // Token Subscription — see project_token_subscription_feature.
    tokenBalance: profileUser?.tokenBalance,
  } as typeof dbUser;

  return (
    <div
      className={cn(
        "md:rounded-lg shadow-md flex flex-col md:flex-row bg-gray-100 dark:bg-neutral-800 flex-1 border border-neutral-200 dark:border-neutral-700 overflow-visible md:overflow-hidden m-1 md:m-10 h-auto md:h-[80%]"
      )}
    >
      <Sidebar open={open} setOpen={setOpen} animate={false}>
        <SidebarBody className="justify-between gap-10 lg:pl-6">
          <div className="flex flex-col flex-1  overflow-hidden">
            <Logo
              fullName={dbUser.name}
              email={dbUser.email}
              profileImage={dbUser.profileImage}
            />
            <div className="mt-4 flex flex-col gap-2 overflow-hidden">
              <ScrollArea color="#FFFFFFFF" className="px-4 ">
                <div className="hidden lg:block font-normal text-md text-neutral-700">
                  General
                </div>
                {generalLinks.map((link, idx) => (
                  <SidebarLink
                    onClick={() => {
                      if (hasAccess || link.label === "Subscription") {
                        setnavItem(link.label);
                        setOpen(false);
                        setAccordionValue(undefined);
                      }
                    }}
                    key={idx}
                    link={link}
                    className={cn(
                      "pl-3 hover:bg-gray-200/70 rounded-md",
                      navItem === link.label && "bg-gray-300/50",
                      !hasAccess &&
                        link.label !== "Subscription" &&
                        "opacity-50 pointer-events-none"
                    )}
                    disabled={!hasAccess && link.label !== "Subscription"}
                  />
                ))}

                {isAdmin && (
                  <>
                    <div className="hidden lg:block font-normal text-md text-neutral-700">
                      Management
                    </div>
                    <Accordion
                      type="single"
                      collapsible
                      value={accordionValue}
                      onValueChange={setAccordionValue}
                      className="border-none"
                    >
                      <AccordionItem
                        value="admin-actions"
                        className="border-none"
                      >
                        <AccordionTrigger className="flex items-center gap-2 pl-3 py-2 hover:bg-gray-200/70 rounded-md justify-start hover:no-underline">
                          <IconAdjustments className="text-purple-500 h-5 w-5 flex-shrink-0" />
                          <span className="hover:underline">Admin Actions</span>
                        </AccordionTrigger>
                        <AccordionContent>
                          {adminLinks.map((link, idx) => (
                            <SidebarLink
                              onClick={() => {
                                setnavItem(link.label);
                                setOpen(false);
                              }}
                              key={idx}
                              link={link}
                              className={cn(
                                "pl-6 hover:bg-gray-200/70 rounded-md text-left hover:underline",
                                navItem === link.label && "bg-gray-300/50"
                              )}
                            />
                          ))}
                        </AccordionContent>
                      </AccordionItem>
                    </Accordion>
                  </>
                )}
                {appLinks.map((link, idx) => (
                  <SidebarLink
                    onClick={() => {
                      setnavItem(link.label);
                      setOpen(false);
                      setAccordionValue(undefined);
                    }}
                    key={idx}
                    link={link}
                    className={cn(
                      "pl-3 hover:bg-gray-200/70 rounded-md",
                      navItem === link.label && "bg-gray-300/50"
                    )}
                  />
                ))}
              </ScrollArea>
            </div>
          </div>
          <div>
            <SidebarLink
              link={{
                label: "Log out",
                href: "#",
                icon: (
                  <IconArrowLeft className="text-neutral-700 dark:text-neutral-200 h-5 w-5 flex-shrink-0" />
                ),
              }}
              onClick={() => setModalOpen(true)}
            />
            <LogoutModal
              isOpen={isModalOpen}
              onClose={() => setModalOpen(false)}
              onConfirm={handleLogout}
            />
          </div>
        </SidebarBody>
      </Sidebar>
      <div className="z-30 w-full h-auto md:!h-full flex flex-col gap-2 lg:mr-1 lg:pb-1 overflow-visible md:overflow-hidden">
        <BalanceBar
          userId={activeProfileId}
          phoneSelector={
            phoneProfiles && phoneProfiles.length > 0 ? (
              <select
                value={selectedProfileId ?? ""}
                onChange={(e) => setSelectedProfileId(e.target.value)}
                className="ml-4 text-sm rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-neutral-700 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-neutral-300 shadow-sm font-medium min-w-[180px]"
              >
                {phoneProfiles.map((p) => (
                  <option key={p.profileId} value={p.profileId}>
                    {p.displayName ? `${p.displayName} · ${p.phoneNumber}` : p.phoneNumber}
                  </option>
                ))}
              </select>
            ) : undefined
          }
        />
        {navItem === "Dashboard" && isAdmin && <DashboardMain />}
        {navItem === "USSD Dialer" && <USSD_DialerMain user={effectiveUser} />}
        {navItem === "Blacklist" && <BlacklistMain user={effectiveUser} />}
        {navItem === "Bulk SMS" && <BulkSmsMain userId={activeProfileId} />}
        {navItem === "Scheduler" && <SchedulerMain user={effectiveUser} />}
        {navItem === "Subscription" && profileUser !== undefined && (
          <SubscriptionMain
            user={effectiveUser}
            paymentUserId={profileUser?.userId ?? null}
          />
        )}
        {navItem === "Users" && isAdmin && <UsersMain />}
        {navItem === "Promo SMS" && isAdmin && <PromoSmsMain />}
        {navItem === "Settings" && <SettingsMain user={dbUser} />}
        {navItem === "Store" && <StoreMain userId={activeProfileId} />}
        {navItem === "Transactions" && <TransactionsMain userId={activeProfileId} />}
        {navItem === "Offers" && <WebsiteMain userId={activeProfileId} />}
        {navItem === "Smart Offers" && <SmartOffersMain userId={activeProfileId} />}
        {navItem === "Statistics" && <StatisticsMain userId={activeProfileId} />}
        {/* {navItem === "Data Migration" && isAdmin && <ConvexMigration />} */}
        {navItem === "Pattern Offers" && isAdmin && <PatternOffersMain userId={userId} />}
        {navItem === "SafApp Offers" && isAdmin && <SafAppOffersMain userId={userId} />}
        {navItem === "Revenue" && isAdmin && <RevenueMain userId={userId} />}
        {navItem === "App Config" && isAdmin && <AppConfigMain userId={userId} />}
        {navItem === "Airtime Partner" && isAdmin && <AirtimePartnerMain userId={userId} />}
        {navItem === "Token Bundles" && isAdmin && <TokenBundlesMain />}
        {navItem === "Help" && <HelpMain userId={userId} isAdmin={isAdmin} />}
        {/* {navItem === "Download App" && <DownloadMain />} */}
      </div>
    </div>
  );
}


import { useCallback, useEffect, useRef, useState } from "react";
import "./App.css";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

interface User {
  id: string;
  name: string | null;
  email: string;
  image?: string;
  username?: string | null;
}

interface EmailAccount {
  id: string;
  email: string;
  displayName: string | null;
  hourlyLimit: number;
  isActive: boolean;
}

interface UploadResult {
  status: string;
  message: string;
  totalRecipients?: number;
  invalidRows?: number[];
  recipients?: string[];
}

interface CampaignForm {
  name: string;
  subject: string;
  body: string;
  delaySeconds: number;
  hourlyLimit: number;
  startAt: string;
}

interface MailRow {
  id: string;
  recipient: string;
  subject: string;
  preview?: string;
  scheduledAt?: string;
  sentAt?: string | null;
  status: string;
  sender?: string;
}

interface CampaignSummary {
  id: string;
  name: string;
  subject: string;
  status: string;
  createdAt: string;
  totalRecipients: number;
  sent: number;
  pending: number;
  failed: number;
}

interface NewAccountForm {
  email: string;
  displayName: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPassword: string;
  hourlyLimit: number;
}

const initialAccountForm: NewAccountForm = {
  email: "",
  displayName: "",
  smtpHost: "smtp.gmail.com",
  smtpPort: 587,
  smtpUser: "",
  smtpPassword: "",
  hourlyLimit: 50,
};

function getOAuthCallbackMessages() {
  const params = new URLSearchParams(window.location.search);
  const authResult = params.get("auth");
  const slackResult = params.get("slack");
  const messages = { error: "", success: "", slackConnected: slackResult === "connected" };

  if (authResult === "google-failed") {
    messages.error = "Google sign-in failed. Please try again.";
  }
  if (slackResult === "connected") {
    messages.success = "Slack connected successfully.";
  } else if (slackResult === "denied") {
    messages.error = "Slack authorization was denied.";
  } else if (slackResult === "unavailable") {
    messages.error = "Slack could not finish connecting. Sign in again and retry.";
  } else if (slackResult === "invalid-state") {
    messages.error = "Slack authorization expired. Please reconnect.";
  } else if (slackResult === "failed") {
    messages.error = "Slack connection failed. Check the Slack app configuration and retry.";
  }
  return messages;
}

function GoogleMark() {
  return (
    <svg className="google-mark" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.75 7.18l7.73 6C44.43 37.93 46.98 31.7 46.98 24.55z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24s.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [callbackMessages] = useState(getOAuthCallbackMessages);

  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authView, setAuthView] = useState<"login" | "register">("login");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [registerUsername, setRegisterUsername] = useState("");
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [registerConfirmPassword, setRegisterConfirmPassword] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);
  const [showSendLater, setShowSendLater] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] =
    useState<UploadResult | null>(null);

  const [accounts, setAccounts] = useState<EmailAccount[]>([]);
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);

  const [showAddAccount, setShowAddAccount] = useState(false);
  const [showSenderPicker, setShowSenderPicker] = useState(false);
  const [addingAccount, setAddingAccount] = useState(false);
  const [newAccount, setNewAccount] =
    useState<NewAccountForm>({ ...initialAccountForm });

  const [campaign, setCampaign] = useState<CampaignForm>({
    name: "",
    subject: "",
    body: "",
    delaySeconds: 10,
    hourlyLimit: 50,
    startAt: "",
  });

  const [activeTab, setActiveTab] = useState<"compose" | "scheduled" | "sent">("scheduled");
  const [mailRows, setMailRows] = useState<MailRow[]>([]);
  const [mailLoading, setMailLoading] = useState(false);
  const [mailSearch, setMailSearch] = useState("");
  const [slackConnected, setSlackConnected] = useState(callbackMessages.slackConnected);
  const [slackConfigured, setSlackConfigured] = useState(false);
  const [avatarFailedUrl, setAvatarFailedUrl] = useState("");

  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [creatingCampaign, setCreatingCampaign] = useState(false);
  const [actionCampaignId, setActionCampaignId] =
    useState<string | null>(null);

  const [deletingAccountId, setDeletingAccountId] =
    useState<string | null>(null);

  const [verifyingAccountId, setVerifyingAccountId] =
    useState<string | null>(null);

  const [error, setError] = useState(callbackMessages.error);
  const [success, setSuccess] = useState(callbackMessages.success);

  // Fetch sender accounts
  const fetchAccounts = async () => {
    setLoadingAccounts(true);

    try {
      const response = await fetch(`${API_URL}/api/email-accounts`, {
        credentials: "include",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to fetch sender accounts");
      }

      const activeAccounts: EmailAccount[] = (data.accounts || []).filter(
        (account: EmailAccount) => account.isActive
      );

      setAccounts(activeAccounts);

      setSelectedAccounts((previous) => {
        const stillActive = previous.filter((id) =>
          activeAccounts.some((account) => account.id === id)
        );

        return stillActive.length > 0
          ? stillActive
          : activeAccounts.slice(0, 1).map((account) => account.id);
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load sender accounts"
      );
    } finally {
      setLoadingAccounts(false);
    }
  };

  // Toggle sender account selection
  const toggleAccount = (accountId: string) => {
    setSelectedAccounts((previous) =>
      previous.includes(accountId)
        ? previous.filter((id) => id !== accountId)
        : [...previous, accountId]
    );
  };

  // Add a new sender email account
  const handleAddAccount = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (
      !newAccount.email.trim() ||
      !newAccount.smtpHost.trim() ||
      !newAccount.smtpUser.trim() ||
      !newAccount.smtpPassword
    ) {
      setError("Please fill in all required sender account details.");
      return;
    }

    if (
      !Number.isInteger(newAccount.smtpPort) ||
      newAccount.smtpPort < 1 ||
      newAccount.smtpPort > 65535 ||
      !Number.isInteger(newAccount.hourlyLimit) ||
      newAccount.hourlyLimit < 1
    ) {
      setError("Please enter a valid SMTP port and hourly limit.");
      return;
    }

    setAddingAccount(true);

    try {
      const response = await fetch(`${API_URL}/api/email-accounts`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(newAccount),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to add sender account.");
      }

      setNewAccount({ ...initialAccountForm });
      setShowAddAccount(false);

      await fetchAccounts();

      if (data.account?.id) {
        setSelectedAccounts((previous) =>
          previous.includes(data.account.id)
            ? previous
            : [...previous, data.account.id]
        );
      }

      setSuccess("Sender email account added successfully.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to add sender account."
      );
    } finally {
      setAddingAccount(false);
    }
  };

  // Verify SMTP connection
  const handleVerifyAccount = async (account: EmailAccount) => {
    setError("");
    setSuccess("");
    setVerifyingAccountId(account.id);

    try {
      const response = await fetch(
        `${API_URL}/api/email-accounts/${account.id}/verify`,
        {
          method: "POST",
          credentials: "include",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "SMTP verification failed.");
      }

      setSuccess(
        data.message || `SMTP connection verified for ${account.email}.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to verify SMTP connection."
      );
    } finally {
      setVerifyingAccountId(null);
    }
  };

  // Delete a sender email account
  const handleDeleteAccount = async (account: EmailAccount) => {
    const confirmed = window.confirm(
      `Are you sure you want to delete ${account.email}?`
    );

    if (!confirmed) return;

    setError("");
    setSuccess("");
    setDeletingAccountId(account.id);

    try {
      const response = await fetch(
        `${API_URL}/api/email-accounts/${account.id}`,
        {
          method: "DELETE",
          credentials: "include",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to delete sender account.");
      }

      setSelectedAccounts((previous) =>
        previous.filter((id) => id !== account.id)
      );

      await fetchAccounts();

      setSuccess("Sender account deleted successfully.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to delete sender account."
      );
    } finally {
      setDeletingAccountId(null);
    }
  };

  // Fetch campaign history
  const fetchCampaigns = async () => {
    setLoadingCampaigns(true);

    try {
      const response = await fetch(`${API_URL}/api/campaigns`, {
        credentials: "include",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Failed to fetch campaigns");
      }

      setCampaigns(data.campaigns || []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load campaign history"
      );
    } finally {
      setLoadingCampaigns(false);
    }
  };

  // Pause, resume, or cancel a campaign
  const handleCampaignAction = async (
    campaignId: string,
    action: "pause" | "resume" | "cancel"
  ) => {
    setError("");
    setSuccess("");
    setActionCampaignId(campaignId);

    try {
      const response = await fetch(
        `${API_URL}/api/campaigns/${campaignId}/${action}`,
        {
          method: "POST",
          credentials: "include",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || `Failed to ${action} campaign`);
      }

      setSuccess(data.message || `Campaign ${action} successfully.`);
      await fetchCampaigns();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Unable to ${action} campaign`
      );
    } finally {
      setActionCampaignId(null);
    }
  };

  // Check authentication
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const response = await fetch(`${API_URL}/api/auth/me`, {
          credentials: "include",
        });

        const data = await response.json();

        if (response.ok && data.status === "success") {
          setUser(data.user);
        }
      } catch {
        setError("Unable to connect to the backend.");
      } finally {
        setAuthLoading(false);
      }
    };

    checkAuth();
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("auth") && !params.has("slack")) return;

    params.delete("auth");
    params.delete("slack");
    const query = params.toString();
    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`
    );
  }, []);

  const fetchSlackStatus = async () => {
    try {
      const response = await fetch(`${API_URL}/api/slack/status`, { credentials: "include" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not check Slack status");
      setSlackConnected(Boolean(data.connected));
      setSlackConfigured(Boolean(data.configured));
    } catch (err) {
      setSlackConnected(false);
      setSlackConfigured(false);
      setError(err instanceof Error ? err.message : "Could not check Slack status");
    }
  };

  const handleSlackConnect = () => {
    setError("");
    setSuccess("");
    if (!slackConfigured) {
      setError("Slack is not configured. Add SLACK_CLIENT_ID, SLACK_CLIENT_SECRET, and SLACK_CALLBACK_URL to backend/.env.");
      return;
    }
    window.location.href = `${API_URL}/api/slack/connect`;
  };

  const handleSlackDisconnect = async () => {
    setError("");
    setSuccess("");
    try {
      const response = await fetch(`${API_URL}/api/slack/disconnect`, {
        method: "POST",
        credentials: "include",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not disconnect Slack");
      setSlackConnected(false);
      setSuccess("Slack disconnected. You can reconnect at any time.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disconnect Slack");
    }
  };

  const fetchMailRows = useCallback(async () => {
    if (!user || activeTab === "compose") return;
    setMailLoading(true);
    try {
      const endpoint = activeTab === "scheduled" ? "scheduled" : "sent";
      const response = await fetch(`${API_URL}/api/emails/${endpoint}`, { credentials: "include" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not load emails");
      setMailRows(data.emails || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load emails");
    } finally { setMailLoading(false); }
  }, [user, activeTab]);

  // Load sender accounts and campaign history after login.
  useEffect(() => {
    if (!user) return;
    const task = window.setTimeout(() => {
      void fetchAccounts();
      void fetchCampaigns();
      void fetchSlackStatus();
    }, 0);
    return () => window.clearTimeout(task);
  }, [user]);

  useEffect(() => {
    if (mailSearch.trim()) return;
    const task = window.setTimeout(() => { void fetchMailRows(); }, 0);
    if (!user || activeTab === "compose") return () => window.clearTimeout(task);
    const refresh = window.setInterval(() => { void fetchMailRows(); }, 10000);
    return () => { window.clearTimeout(task); window.clearInterval(refresh); };
  }, [fetchMailRows, user, activeTab, mailSearch]);

  const handleEmailSearch = async () => {
    if (mailSearch.trim().length < 2) { await fetchMailRows(); return; }
    setMailLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/emails/search?q=${encodeURIComponent(mailSearch.trim())}`, { credentials: "include" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Search unavailable");
      setMailRows((data.emails || []).map((row: Record<string, unknown>) => ({
        id: String(row.id || ""), recipient: String(row.recipient || ""), subject: String(row.subject || ""),
        preview: String(row.preview || row.body || "").replace(/\s+/g, " ").slice(0, 120),
        scheduledAt: row.scheduledAt ? String(row.scheduledAt) : undefined, sentAt: row.sentAt ? String(row.sentAt) : null,
        status: String(row.status || ""), sender: String(row.sender || ""),
      })));
    } catch (err) { setError(err instanceof Error ? err.message : "Search unavailable"); }
    finally { setMailLoading(false); }
  };

  // Google login
  const handleLogin = () => {
    window.location.href = `${API_URL}/api/auth/google?returnTo=${encodeURIComponent(window.location.origin)}`;
  };

  const handlePasswordLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (!loginIdentifier.trim() || !loginPassword) {
      setError("Enter your username or email and password.");
      return;
    }
    setAuthSubmitting(true);
    try {
      const response = await fetch(`${API_URL}/api/auth/login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usernameOrEmail: loginIdentifier, password: loginPassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Login failed");
      setUser(data.user);
      setLoginPassword("");
      setSuccess("Logged in successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleRegister = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (!registerUsername.trim() || !registerEmail.trim() || !registerPassword || !registerConfirmPassword) {
      setError("Complete all registration fields.");
      return;
    }
    if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(registerUsername.trim())) {
      setError("Username must be 3-30 characters using letters, numbers, dots, underscores or hyphens.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(registerEmail.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    if (registerPassword.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (registerPassword !== registerConfirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setAuthSubmitting(true);
    try {
      const response = await fetch(`${API_URL}/api/auth/register`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: registerUsername,
          email: registerEmail,
          password: registerPassword,
          confirmPassword: registerConfirmPassword,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Registration failed");
      setUser(data.user);
      setRegisterPassword("");
      setRegisterConfirmPassword("");
      setSuccess("Account registered successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setAuthSubmitting(false);
    }
  };

  // Logout
  const handleLogout = async () => {
    try {
      const response = await fetch(`${API_URL}/api/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Could not end the login session");

      setUser(null);
      setAccounts([]);
      setSelectedAccounts([]);
      setSelectedFile(null);
      setUploadResult(null);
      setCampaigns([]);
      setSlackConnected(false);
      setError("");
      setSuccess("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Logout failed. Please try again.");
    }
  };

  // Select CSV or TXT
  const handleFileChange = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];

    if (!file) return;

    setSelectedFile(file);
    setUploadResult(null);
    setError("");
    setSuccess("");
  };

  // Upload recipients
  const handleUpload = async () => {
    if (!selectedFile) {
      setError("Please select a CSV or TXT file first.");
      return;
    }

    setUploading(true);
    setError("");
    setSuccess("");
    setUploadResult(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const response = await fetch(`${API_URL}/api/recipients/upload`, {
        method: "POST",
        credentials: "include",
        body: formData,
      });

      const data: UploadResult = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "File upload failed.");
      }

      setUploadResult(data);
      setSuccess(data.message);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong during upload."
      );
    } finally {
      setUploading(false);
    }
  };

  // Reset uploaded file
  const handleReset = () => {
    setSelectedFile(null);
    setUploadResult(null);
    setError("");
    setSuccess("");

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  // Update campaign form
  const handleCampaignChange = (
    event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = event.target;

    setCampaign((previous) => ({
      ...previous,
      [name]:
        name === "delaySeconds" || name === "hourlyLimit"
          ? Number(value)
          : value,
    }));
  };

  // Create and schedule campaign
  const handleScheduleCampaign = async () => {
    setError("");
    setSuccess("");

    if (
      !campaign.subject.trim() ||
      !campaign.body.trim()
    ) {
      setError("Please fill in the subject and body.");
      return;
    }

    if (selectedAccounts.length === 0) {
      setError("Please select at least one sender email account.");
      return;
    }

    if (!uploadResult?.recipients?.length) {
      setError("Please upload a recipient file first.");
      return;
    }

    if (
      !Number.isInteger(campaign.delaySeconds) ||
      campaign.delaySeconds < 1 ||
      !Number.isInteger(campaign.hourlyLimit) ||
      campaign.hourlyLimit < 1
    ) {
      setError("Please enter valid delay and hourly limit values.");
      return;
    }

    let transport: "ethereal" | "smtp";
    try {
      const healthResponse = await fetch(`${API_URL}/api/health/`);
      const health = await healthResponse.json();
      if (!healthResponse.ok || !health.emailTransport) throw new Error("Cannot verify email transport. Please check the backend before scheduling.");
      transport = health.emailTransport;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cannot verify email transport.");
      return;
    }

    const deliveryNotice = transport === "ethereal"
      ? "Emails will go to the Ethereal test inbox, not real recipients."
      : "SMTP mode is enabled. Emails may be delivered to REAL recipients. Only continue if you have permission.";
    const confirmed = window.confirm(
      `You are about to schedule ${uploadResult.recipients.length} emails using ${selectedAccounts.length} sender account(s).\n\n${deliveryNotice}\n\nContinue?`
    );

    if (!confirmed) return;

    setCreatingCampaign(true);

    try {
      const createResponse = await fetch(`${API_URL}/api/campaigns`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...campaign, name: campaign.name.trim() || campaign.subject.trim(), startAt: campaign.startAt ? new Date(campaign.startAt).toISOString() : null }),
      });

      const createData = await createResponse.json();

      if (!createResponse.ok || !createData.campaign?.id) {
        throw new Error(createData.message || "Campaign creation failed.");
      }

      const campaignId = createData.campaign.id;

      const scheduleResponse = await fetch(
        `${API_URL}/api/campaigns/${campaignId}/schedule`,
        {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            emailAccountIds: selectedAccounts,
            recipients: uploadResult.recipients,
          }),
        }
      );

      const scheduleData = await scheduleResponse.json();

      if (!scheduleResponse.ok) {
        throw new Error(
          `Campaign ${campaignId} was created, but scheduling failed: ` +
            (scheduleData.message || "Unknown error")
        );
      }

      const distribution = scheduleData.senderDistribution
        ?.map(
          (sender: { email: string; assignedEmails: number }) =>
            `${sender.email}: ${sender.assignedEmails}`
        )
        .join("\n");

      setSuccess(
        `Campaign scheduled successfully! ${scheduleData.totalRecipients} emails added to the schedule.` +
          (distribution ? `\nSender distribution:\n${distribution}` : "")
      );

      setCampaign({
        name: "",
        subject: "",
        body: "",
        delaySeconds: 10,
        hourlyLimit: 50,
        startAt: "",
      });

      handleReset();
      setActiveTab("scheduled");
      await fetchCampaigns();
      await fetchMailRows();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Campaign scheduling failed."
      );
    } finally {
      setCreatingCampaign(false);
    }
  };

  if (authLoading) {
    return <div className="loading-screen">Checking authentication...</div>;
  }

  return (
    <div className="app">
      <header className={`navbar ${user ? "authenticated-navbar" : "login-navbar"}`}>
        <div className="brand">
          <div className="brand-icon">R</div>
          <span>Reachinbox</span>
        </div>

        {user ? (
          <div className="user-section">
            {user.image && avatarFailedUrl !== user.image && <img className="user-avatar" src={user.image} alt="" onError={() => setAvatarFailedUrl(user.image || "")} />}
            <div className="user-info">
              <span className="user-name">{user.name || user.email}</span>
              <span className="user-email">{user.email}</span>
            </div>

            <button className="logout-button" onClick={handleLogout}>
              Logout
            </button>
          </div>
        ) : (
          <button className="login-button" onClick={handleLogin}>
            Sign in with Google
          </button>
        )}
      </header>

      {user && activeTab !== "compose" && <aside className="figma-sidebar">
        <div className="sidebar-brand">ONB</div>
        <div className="sidebar-profile">
          {user.image && avatarFailedUrl !== user.image ? <img src={user.image} alt="" onError={() => setAvatarFailedUrl(user.image || "")} /> : <span className="sidebar-profile-initial">{(user.name || user.username || user.email).slice(0, 1).toUpperCase()}</span>}
          <div><strong>{user.name || user.username || user.email}</strong><span>{user.email}</span></div>
          <span className="profile-chevron">⌄</span>
        </div>
        <button className="sidebar-compose" onClick={() => { setActiveTab("compose"); setShowSendLater(false); }}>Compose</button>
        <span className="sidebar-section-label">CORE</span>
        <button className={`sidebar-nav ${activeTab === "scheduled" ? "active" : ""}`} onClick={() => setActiveTab("scheduled")}><span className="nav-icon">◷</span><span>Scheduled</span><small>{campaigns.reduce((sum, item) => sum + item.pending, 0)}</small></button>
        <button className={`sidebar-nav ${activeTab === "sent" ? "active" : ""}`} onClick={() => setActiveTab("sent")}><span className="nav-icon">➤</span><span>Sent</span><small>{campaigns.reduce((sum, item) => sum + item.sent, 0)}</small></button>
        <a className="sidebar-nav queue-dashboard-link" href={`${API_URL}/admin/queues`} target="_blank" rel="noopener noreferrer" aria-label="Queue Dashboard" title="Queue Dashboard"><span className="nav-icon">▦</span><span>Queue Dashboard</span></a>
        <div className="sidebar-spacer" />
        <button
          className="sidebar-nav slack-nav"
          onClick={() => slackConnected ? void handleSlackDisconnect() : handleSlackConnect()}
          disabled={!slackConfigured && !slackConnected}
          title={!slackConfigured && !slackConnected ? "Configure Slack credentials in backend/.env to connect" : undefined}
        >
          <span className="nav-icon">{slackConnected ? "✓" : "＋"}</span>
          <span>{slackConnected ? "Disconnect Slack" : slackConfigured ? "Connect Slack" : "Slack not configured"}</span>
        </button>
        <button className="sidebar-nav sidebar-logout" onClick={() => void handleLogout()}>↪ <span>Log out</span></button>
      </aside>}

      <main className={`main-content ${user && activeTab !== "compose" ? "with-sidebar" : ""} ${activeTab === "compose" ? "compose-open" : ""}`}>
        {!user && <section className="welcome-section">
          <span className="eyebrow">EMAIL CAMPAIGN MANAGEMENT</span>
          <h1>Manage your email campaigns</h1>
          <p>
            Upload recipients, organize your contacts, and schedule your
            email campaigns from one place.
          </p>
        </section>}

        {!user ? (
          <section className="login-card">
            {authView === "login" ? (
              <form onSubmit={handlePasswordLogin} className="auth-form">
                <h2>Login</h2>
                <button type="button" className="google-login-button" onClick={handleLogin}>
                  <GoogleMark />
                  <span>Continue with Google</span>
                </button>
                <div className="auth-divider"><span>or sign in with email</span></div>
                <label htmlFor="login-identifier">Email ID</label>
                <input id="login-identifier" value={loginIdentifier} onChange={(event) => setLoginIdentifier(event.target.value)} autoComplete="username" />
                <label htmlFor="login-password">Password</label>
                <div className="password-field">
                  <input id="login-password" type={showLoginPassword ? "text" : "password"} value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} autoComplete="current-password" />
                  <button type="button" onClick={() => setShowLoginPassword((visible) => !visible)} aria-label={showLoginPassword ? "Hide password" : "Show password"}>{showLoginPassword ? "Hide" : "Show"}</button>
                </div>
                <button className="login-button" type="submit" disabled={authSubmitting}>{authSubmitting ? "Logging in..." : "Login"}</button>
                <button type="button" className="auth-switch" onClick={() => { setError(""); setSuccess(""); setAuthView("register"); }}>Create an account</button>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="auth-form register-form">
                <h2>Register</h2>
                <label htmlFor="register-username">Username</label>
                <input id="register-username" value={registerUsername} onChange={(event) => setRegisterUsername(event.target.value)} autoComplete="username" />
                <label htmlFor="register-email">Email</label>
                <input id="register-email" type="email" value={registerEmail} onChange={(event) => setRegisterEmail(event.target.value)} autoComplete="email" />
                <label htmlFor="register-password">Password</label>
                <div className="password-field">
                  <input id="register-password" type={showRegisterPassword ? "text" : "password"} value={registerPassword} onChange={(event) => setRegisterPassword(event.target.value)} autoComplete="new-password" />
                  <button type="button" onClick={() => setShowRegisterPassword((visible) => !visible)} aria-label={showRegisterPassword ? "Hide password" : "Show password"}>{showRegisterPassword ? "Hide" : "Show"}</button>
                </div>
                <label htmlFor="register-confirm-password">Confirm password</label>
                <input id="register-confirm-password" type={showRegisterPassword ? "text" : "password"} value={registerConfirmPassword} onChange={(event) => setRegisterConfirmPassword(event.target.value)} autoComplete="new-password" />
                <button className="login-button" type="submit" disabled={authSubmitting}>{authSubmitting ? "Registering..." : "Register"}</button>
                <button type="button" className="auth-switch" onClick={() => { setError(""); setSuccess(""); setAuthView("login"); }}>Back to Login</button>
              </form>
            )}
          </section>
        ) : (
          <>
            {activeTab === "compose" && <>
            <div className="compose-toolbar">
              <button className="compose-back" onClick={() => setActiveTab("scheduled")} aria-label="Back to scheduled emails">←</button>
              <h1>Compose New Email</h1>
              <div className="compose-toolbar-actions">
                <button className="compose-icon-button" onClick={() => setShowSendLater((open) => !open)} aria-label="Send later" title="Send later">◷</button>
                <button className="compose-send-button" onClick={() => void handleScheduleCampaign()} disabled={creatingCampaign}>{creatingCampaign ? "Sending..." : "Send"}</button>
                {showSendLater && <div className="send-later-popover">
                  <strong>Send Later</strong>
                  <label htmlFor="send-later-date">Pick date &amp; time</label>
                  <input id="send-later-date" type="datetime-local" value={campaign.startAt} onChange={(event) => setCampaign((previous) => ({ ...previous, startAt: event.target.value }))} />
                  <div className="send-later-suggestions">
                    {[{ label: "Today, 11:00 AM", dayOffset: 0, hour: 11 }, { label: "Tomorrow, 10:00 AM", dayOffset: 1, hour: 10 }, { label: "Tomorrow, 1:00 PM", dayOffset: 1, hour: 13 }].map((suggestion) => (
                      <button key={suggestion.label} type="button" onClick={() => {
                        const suggestedAt = new Date();
                        suggestedAt.setDate(suggestedAt.getDate() + suggestion.dayOffset);
                        suggestedAt.setHours(suggestion.hour, 0, 0, 0);
                        if (suggestedAt.getTime() <= Date.now()) suggestedAt.setDate(suggestedAt.getDate() + 1);
                        const value = new Date(suggestedAt.getTime() - suggestedAt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
                        setCampaign((previous) => ({ ...previous, startAt: value }));
                      }}>{suggestion.label}</button>
                    ))}
                  </div>
                  <div className="send-later-actions"><button type="button" onClick={() => { setCampaign((previous) => ({ ...previous, startAt: "" })); setShowSendLater(false); }}>Cancel</button><button type="button" onClick={() => setShowSendLater(false)}>Done</button></div>
                </div>}
              </div>
            </div>
            <div className="compose-from-row compose-from-top">
              <label htmlFor="compose-from">From</label>
              <select id="compose-from" value={selectedAccounts[0] || ""} onChange={(event) => setSelectedAccounts((previous) => event.target.value ? [event.target.value, ...previous.filter((id) => id !== event.target.value)] : [])} disabled={loadingAccounts || accounts.length === 0}>
                {accounts.length === 0 && <option value="">Add a sender account</option>}
                {accounts.map((account) => <option key={account.id} value={account.id}>{account.email}</option>)}
              </select>
              <button type="button" className="compose-add-sender" onClick={() => setShowSenderPicker((visible) => !visible)} aria-label="Select additional sender accounts" title="Select additional senders">⋯</button>
              <button type="button" className="compose-add-sender" onClick={() => setShowAddAccount((visible) => !visible)} aria-label="Add sender account" title="Add sender account">＋</button>
              {showSenderPicker && <div className="compose-sender-picker">
                <strong>Send from</strong>
                {accounts.map((account) => <label key={account.id}><input type="checkbox" checked={selectedAccounts.includes(account.id)} onChange={() => toggleAccount(account.id)} />{account.email}</label>)}
              </div>}
            </div>
            <section className="upload-card recipient-card">
              <div className="card-heading">
                <div>
                  <h2>Upload recipients</h2>
                  <p>Select a CSV or TXT file containing email addresses.</p>
                </div>
                <span className="step-label">STEP 01</span>
              </div>

              <div className="upload-area">
                <div className="upload-icon">↑</div>
                <h3>Choose your recipient file</h3>
                <p>Choose CSV/TXT file</p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  onChange={handleFileChange}
                  hidden
                />

                <button
                  className="choose-button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading || creatingCampaign}
                >
                  Choose file
                </button>

                {selectedFile && (
                  <div className="selected-file">
                    <span>📄</span>
                    <span>{selectedFile.name}</span>
                    <button
                      className="remove-file"
                      onClick={handleReset}
                      disabled={uploading || creatingCampaign}
                      aria-label="Remove selected file"
                    >
                      ×
                    </button>
                  </div>
                )}
              </div>

              <button
                className="upload-button"
                onClick={handleUpload}
                disabled={!selectedFile || uploading || creatingCampaign}
              >
                {uploading ? "Uploading..." : "Upload recipients"}
              </button>

              {uploadResult && (
                <div className="result-section">
                  <div className="success-message">
                    <strong>{uploadResult.message}</strong>
                    <span>
                      {uploadResult.totalRecipients} valid recipients found.
                    </span>
                  </div>

                  <div className="result-stats">
                    <div className="stat-card">
                      <span>Valid recipients</span>
                      <strong>{uploadResult.totalRecipients ?? 0}</strong>
                    </div>

                    <div className="stat-card">
                      <span>Invalid rows</span>
                      <strong>{uploadResult.invalidRows?.length ?? 0}</strong>
                    </div>
                  </div>

                  {uploadResult.invalidRows &&
                    uploadResult.invalidRows.length > 0 && (
                      <div className="invalid-rows">
                        <strong>Invalid rows:</strong>{" "}
                        {uploadResult.invalidRows.join(", ")}
                      </div>
                    )}

                  <div className="recipient-list">
                    <h3>Recipient preview</h3>

                    {uploadResult.recipients?.map((email, index) => (
                      <div className="recipient-item" key={email}>
                        <span>{index + 1}</span>
                        {email}
                      </div>
                    ))}
                  </div>

                  <button
                    className="reset-button"
                    onClick={handleReset}
                    disabled={creatingCampaign}
                  >
                    Upload another file
                  </button>
                </div>
              )}
            </section>

            <section className="upload-card campaign-card">
              <div className="card-heading">
                <div>
                  <h2>Create campaign</h2>
                  <p>Configure your email campaign before scheduling.</p>
                </div>
                <span className="step-label">STEP 02</span>
              </div>

              <div className="campaign-form">
                <label htmlFor="campaign-subject">Email subject</label>
                <input
                  id="campaign-subject"
                  name="subject"
                  value={campaign.subject}
                  onChange={handleCampaignChange}
                  placeholder="Subject"
                />

                <label htmlFor="campaign-body">Email body</label>
                <div className="editor-toolbar" aria-label="Text formatting">
                  <button type="button" aria-label="Undo">↶</button><button type="button" aria-label="Redo">↷</button><span />
                  <button type="button" aria-label="Bold"><strong>B</strong></button><button type="button" aria-label="Italic"><em>I</em></button><button type="button" aria-label="Underline"><u>U</u></button><span />
                  <button type="button" aria-label="Bullet list">☷</button><button type="button" aria-label="Insert link">↗</button>
                </div>
                <textarea
                  id="campaign-body"
                  name="body"
                  value={campaign.body}
                  onChange={handleCampaignChange}
                  placeholder="Type Your Reply..."
                  rows={6}
                />

                <div className="sender-management">
                  <button
                    type="button"
                    className="choose-button"
                    onClick={() =>
                      setShowAddAccount((previous) => !previous)
                    }
                    disabled={creatingCampaign || addingAccount}
                  >
                    {showAddAccount
                      ? "Close form"
                      : "+ Add Sender Account"}
                  </button>

                  {showAddAccount && (
                    <form
                      className="sender-add-form"
                      onSubmit={handleAddAccount}
                    >
                      <h3>Add a sender email account</h3>

                      <label htmlFor="sender-email">Email address</label>
                      <input
                        id="sender-email"
                        type="email"
                        value={newAccount.email}
                        onChange={(e) =>
                          setNewAccount({
                            ...newAccount,
                            email: e.target.value,
                          })
                        }
                        placeholder="name@example.com"
                        required
                      />

                      <label htmlFor="sender-display-name">
                        Display name
                      </label>
                      <input
                        id="sender-display-name"
                        value={newAccount.displayName}
                        onChange={(e) =>
                          setNewAccount({
                            ...newAccount,
                            displayName: e.target.value,
                          })
                        }
                        placeholder="Your name"
                      />

                      <label htmlFor="sender-smtp-host">SMTP host</label>
                      <input
                        id="sender-smtp-host"
                        value={newAccount.smtpHost}
                        onChange={(e) =>
                          setNewAccount({
                            ...newAccount,
                            smtpHost: e.target.value,
                          })
                        }
                        required
                      />

                      <div className="form-grid">
                        <div>
                          <label htmlFor="sender-smtp-port">SMTP port</label>
                          <input
                            id="sender-smtp-port"
                            type="number"
                            min="1"
                            max="65535"
                            value={newAccount.smtpPort}
                            onChange={(e) =>
                              setNewAccount({
                                ...newAccount,
                                smtpPort: Number(e.target.value),
                              })
                            }
                            required
                          />
                        </div>

                        <div>
                          <label htmlFor="sender-hourly-limit">
                            Hourly limit
                          </label>
                          <input
                            id="sender-hourly-limit"
                            type="number"
                            min="1"
                            value={newAccount.hourlyLimit}
                            onChange={(e) =>
                              setNewAccount({
                                ...newAccount,
                                hourlyLimit: Number(e.target.value),
                              })
                            }
                            required
                          />
                        </div>
                      </div>

                      <label htmlFor="sender-smtp-user">
                        SMTP username
                      </label>
                      <input
                        id="sender-smtp-user"
                        value={newAccount.smtpUser}
                        onChange={(e) =>
                          setNewAccount({
                            ...newAccount,
                            smtpUser: e.target.value,
                          })
                        }
                        placeholder="name@example.com"
                        required
                      />

                      <label htmlFor="sender-smtp-password">
                        SMTP password / App Password
                      </label>
                      <input
                        id="sender-smtp-password"
                        type="password"
                        value={newAccount.smtpPassword}
                        onChange={(e) =>
                          setNewAccount({
                            ...newAccount,
                            smtpPassword: e.target.value,
                          })
                        }
                        placeholder="Enter your Gmail App Password"
                        autoComplete="new-password"
                        required
                      />

                      <button
                        type="submit"
                        className="upload-button"
                        disabled={addingAccount}
                      >
                        {addingAccount
                          ? "Adding account..."
                          : "Save Sender Account"}
                      </button>
                    </form>
                  )}
                </div>

                <label>Sender email accounts</label>
                <p className="form-note">
                  Select one or more sender accounts. Emails will rotate
                  between selected accounts, respecting each account's hourly
                  limit.
                </p>

                <div className="sender-account-list">
                  {loadingAccounts ? (
                    <p>Loading sender accounts...</p>
                  ) : accounts.length === 0 ? (
                    <p>No active sender accounts available.</p>
                  ) : (
                    accounts.map((account) => (
                      <div className="sender-account-row" key={account.id}>
                        <label className="sender-account-option">
                          <input
                            type="checkbox"
                            checked={selectedAccounts.includes(account.id)}
                            onChange={() => toggleAccount(account.id)}
                            disabled={
                              creatingCampaign ||
                              deletingAccountId !== null
                            }
                          />

                          <span className="sender-account-details">
                            <strong>
                              {account.displayName || account.email}
                            </strong>
                            <span>{account.email}</span>
                            <small>
                              Hourly limit: {account.hourlyLimit}
                            </small>
                          </span>
                        </label>

                        <div className="sender-account-actions">
                          <button
                            type="button"
                            className="verify-account-button"
                            onClick={() => handleVerifyAccount(account)}
                            disabled={
                              verifyingAccountId !== null ||
                              deletingAccountId !== null ||
                              creatingCampaign
                            }
                          >
                            {verifyingAccountId === account.id
                              ? "Verifying..."
                              : "Verify SMTP"}
                          </button>

                          <button
                            type="button"
                            className="delete-account-button"
                            onClick={() => handleDeleteAccount(account)}
                            disabled={
                              deletingAccountId !== null ||
                              verifyingAccountId !== null ||
                              creatingCampaign
                            }
                          >
                            {deletingAccountId === account.id
                              ? "Deleting..."
                              : "Delete"}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <p className="form-note">
                  Selected sender accounts: {selectedAccounts.length}
                </p>

                <div className="form-grid">
                  <div>
                    <label htmlFor="delay-seconds">
                      Delay between 2 emails
                    </label>
                    <input
                      id="delay-seconds"
                      type="number"
                      name="delaySeconds"
                      min="0"
                      value={campaign.delaySeconds}
                      onChange={handleCampaignChange}
                    />
                  </div>

                  <div>
                    <label htmlFor="hourly-limit">
                      Hourly Limit
                    </label>
                    <input
                      id="hourly-limit"
                      type="number"
                      name="hourlyLimit"
                      min="1"
                      value={campaign.hourlyLimit}
                      onChange={handleCampaignChange}
                    />
                  </div>
                </div>

                <p className="form-note">
                  The effective hourly limit respects both your campaign
                  limit and each selected sender account's configured limit.
                </p>

                <div className="campaign-summary">
                  <span>Recipients uploaded</span>
                  <strong>{uploadResult?.recipients?.length ?? 0}</strong>
                </div>

                <button
                  className="upload-button"
                  onClick={handleScheduleCampaign}
                  disabled={
                    creatingCampaign ||
                    uploading ||
                    loadingAccounts ||
                    selectedAccounts.length === 0 ||
                    !uploadResult?.recipients?.length
                  }
                >
                  {creatingCampaign
                    ? "Creating and scheduling..."
                    : "Create and schedule campaign"}
                </button>
              </div>
            </section>

            {/* Campaign History */}
            <section className="upload-card campaign-card">
              <div className="card-heading">
                <div>
                  <h2>Campaign history</h2>
                  <p>View your campaigns and email delivery statistics.</p>
                </div>

                <button
                  className="choose-button"
                  onClick={fetchCampaigns}
                  disabled={loadingCampaigns}
                >
                  {loadingCampaigns ? "Refreshing..." : "Refresh"}
                </button>
              </div>

              {loadingCampaigns && campaigns.length === 0 ? (
                <p className="form-note">Loading campaign history...</p>
              ) : campaigns.length === 0 ? (
                <p className="form-note">
                  No campaigns found. Create your first campaign to see it
                  here.
                </p>
              ) : (
                <div className="history-list">
                  {campaigns.map((item) => (
                    <div className="history-item" key={item.id}>
                      <div className="history-heading">
                        <div>
                          <h3>{item.name}</h3>
                          <p>{item.subject}</p>
                        </div>

                        <div className="campaign-actions">
                          <span
                            className={`campaign-status ${item.status.toLowerCase()}`}
                          >
                            {item.status}
                          </span>

                          {(item.status === "SCHEDULED" ||
                            item.status === "RUNNING") && (
                            <button
                              className="choose-button"
                              onClick={() =>
                                handleCampaignAction(item.id, "pause")
                              }
                              disabled={actionCampaignId !== null}
                            >
                              {actionCampaignId === item.id
                                ? "Please wait..."
                                : "Pause"}
                            </button>
                          )}

                          {item.status === "PAUSED" && (
                            <button
                              className="upload-button"
                              onClick={() =>
                                handleCampaignAction(item.id, "resume")
                              }
                              disabled={actionCampaignId !== null}
                            >
                              {actionCampaignId === item.id
                                ? "Please wait..."
                                : "Resume"}
                            </button>
                          )}

                          {![
                            "COMPLETED",
                            "FAILED",
                            "CANCELLED",
                          ].includes(item.status) && (
                            <button
                              className="cancel-button"
                              onClick={() => {
                                const confirmed = window.confirm(
                                  "Are you sure you want to cancel this campaign? Remaining scheduled emails will not be sent."
                                );

                                if (confirmed) {
                                  handleCampaignAction(item.id, "cancel");
                                }
                              }}
                              disabled={actionCampaignId !== null}
                            >
                              {actionCampaignId === item.id
                                ? "Please wait..."
                                : "Cancel"}
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="history-date">
                        Created: {new Date(item.createdAt).toLocaleString()}
                      </p>

                      <div className="history-stats">
                        <div className="history-stat">
                          <span>Total recipients</span>
                          <strong>{item.totalRecipients}</strong>
                        </div>

                        <div className="history-stat">
                          <span>Sent</span>
                          <strong>{item.sent}</strong>
                        </div>

                        <div className="history-stat">
                          <span>Pending</span>
                          <strong>{item.pending}</strong>
                        </div>

                        <div className="history-stat">
                          <span>Failed</span>
                          <strong>{item.failed}</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
            </>}

            {activeTab !== "compose" && <section className="mail-list-panel">
              <div className="mail-search">
                <input value={mailSearch} onChange={(event) => setMailSearch(event.target.value)} placeholder="⌕  Search" onKeyDown={(event) => { if (event.key === "Enter") void handleEmailSearch(); }} />
                <button className="refresh-mail" onClick={fetchMailRows} aria-label="Refresh emails">↻</button>
              </div>
              {mailLoading ? <div className="mail-empty">Loading emails…</div> : mailRows.length === 0 ? <div className="mail-empty"><strong>No {activeTab} emails yet</strong><span>Schedule an email to see it listed here.</span><button className="sidebar-compose small-compose" onClick={() => setActiveTab("compose")}>Compose New Email</button></div> : <div className="mail-table-wrap"><table className="mail-table"><tbody>{mailRows.map((mail) => <tr key={mail.id}><td className="mail-recipient">To: {mail.recipient}</td><td className="mail-message"><span className={`mail-status ${mail.status.toLowerCase()}`}>{activeTab === "scheduled" ? new Date(mail.scheduledAt || "").toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit", second: "2-digit" }) : "Sent"}</span><strong>{mail.subject}</strong><span className="mail-snippet"> — {mail.preview || mail.sender || ""}</span></td></tr>)}</tbody></table></div>}
            </section>}
          </>
        )}

        {error && <div className="error-message">{error}</div>}

        {success && (
          <div className="success-message status-message">{success}</div>
        )}
      </main>

      <footer className="footer">Reachinbox Email Scheduler</footer>
    </div>
  );
}

export default App;

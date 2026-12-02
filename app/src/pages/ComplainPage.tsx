import React, {
  useEffect,
  useState,
  useMemo,
  useRef,
  useCallback,
} from 'react';
import createStyles from '../style/complainStyle';
import { useTheme } from '../context/ThemeContext';
import en from '../i18n/en';
import {
  useNavigation,
  useFocusEffect,
  useRoute,
} from '@react-navigation/native';
import AttendanceToggle from '../components/attendance';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Modal,
  TextInput,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getMessaging, onMessage } from '@react-native-firebase/messaging';
import { useFilter } from '../hooks/useFilter';
import Filter from '../components/filter';
import Config from 'react-native-config';
import {
  getStatusColor,
  getStatusIcon,
  getStatusName,
  normalizeStatusCode,
  useTicketStatuses,
} from '../hooks/useTicketStatuses';

interface User {
  id: string;
  userName: string;
  email: string;
  mobileNumber?: string | null;
  role: string;
  organisation: {
    _id: string;
    orgType: string;
    name: string;
  };
  permissions?: {
    canViewAllTickets: boolean;
    canAssignTickets: boolean;
  };
}

interface TicketActivity {
  id: string;
  previousStatus?: string | null;
  newStatus?: string | null;
  remark?: string | null;
  createdAt: string;
  actor?: {
    id?: string;
    userName?: string;
    name?: string;
    designation?: string | null;
    role?: string;
  } | null;
}

interface Complaint {
  _id: string;
  module: string;
  problem: string;

  image: {
    url: string;
  }[];

  status: string;
  statusId?: number;
  statusName?: string | null;
  assignedEmployeeId?: string | null;
  assignedEmployee?: {
    _id?: string;
    id?: string;
    userName: string;
    email?: string;
    mobileNumber?: string | null;
    designation?: string | null;
  } | null;

  organisation: {
    _id: string;
    orgType: string;
    name: string;
  };

  createdAt: string;

  user?: {
    _id: string;
    userName: string;
    email: string;
  };
}

const normalizeComplaintStatus = normalizeStatusCode;

// Ticket statistics group the workflow into three buckets.
const OPEN_STATUSES = ['pending', 'assigned'];
const COMPLETED_STATUSES = ['work-completed', 'release-updated'];

const normalizeComplaint = (complaint: any): Complaint => ({
  ...complaint,
  _id: String(complaint?._id ?? complaint?.id ?? ''),
  status: normalizeComplaintStatus(complaint?.status),
  image: Array.isArray(complaint?.image)
    ? complaint.image
    : Array.isArray(complaint?.images)
    ? complaint.images.map((image: any) => ({ ...image, url: image.url ?? '' }))
    : [],
  assignedEmployee: complaint?.assignedEmployee
    ? {
        ...complaint.assignedEmployee,
        _id: String(
          complaint.assignedEmployee._id ?? complaint.assignedEmployee.id ?? '',
        ),
      }
    : null,
});

const ComplainPage = () => {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const processedTicketIdRef = useRef<string | null>(null);

  const { theme, isDarkMode } = useTheme();

  const styles = useMemo(() => createStyles(theme), [theme]);

  const [user, setUser] = useState<User | null>(null);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasUnreadNotifications, setHasUnreadNotifications] = useState(false);

  // Infinite-scroll pagination
  const PAGE_SIZE = 10;
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMoreComplaints, setHasMoreComplaints] = useState(true);
  const currentPageRef = useRef(1);
  const hasMoreComplaintsRef = useRef(true);
  const loadingMoreRef = useRef(false);

  const [attachmentImages, setAttachmentImages] = useState<string[]>([]);
  const [attachmentModalVisible, setAttachmentModalVisible] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);

  const [openFilter, setOpenFilter] = useState(false);

  const [selectedComplaint, setSelectedComplaint] = useState<Complaint | null>(
    null,
  );
  const [employees, setEmployees] = useState<
    Array<{
      id: string;
      userName: string;
      email?: string;
      designation?: string | null;
    }>
  >([]);
  const statuses = useTicketStatuses();
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [employeesError, setEmployeesError] = useState('');
  const [assigningTicket, setAssigningTicket] = useState(false);
  const [activeTicketDropdown, setActiveTicketDropdown] = useState<
    'status' | 'employee' | null
  >(null);
  const [ticketActivities, setTicketActivities] = useState<TicketActivity[]>(
    [],
  );
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [ticketRemark, setTicketRemark] = useState('');
  const [pendingStatusCode, setPendingStatusCode] = useState('');
  const [savingTicketUpdate, setSavingTicketUpdate] = useState(false);

  const {
    softwareFilter,
    setSoftwareFilter,
    organisationFilter,
    setorganisationFilter,
    orgTypeFilter,
    setOrgTypeFilter,
    statusFilter,
    setStatusFilter,
    sortFilter,
    setSortFilter,
    dateFilter,
    setDateFilter,
    customFrom,
    setCustomFrom,
    customTo,
    setCustomTo,
    displayComplain,
    getOrganisations,
  } = useFilter(complaints);

  useEffect(() => {
    getUser();
  }, []);

  useEffect(() => {
    if (user?.role?.toLowerCase() === 'client' && user?.organisation) {
      setorganisationFilter(user.organisation?.name);
    }

    // Staff who triage/assign tickets start with the pending queue. Others
    // (e.g. Developers) only see tickets assigned to them, which are no
    // longer "Pending", so they start with all of their tickets.
    const role = user?.role?.toLowerCase() ?? '';
    if (
      role === 'admin' ||
      (role === 'employee' && user?.permissions?.canAssignTickets === true)
    ) {
      setStatusFilter('pending');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  /* 
     USER
   */

  const getUser = async () => {
    try {
      const token = await AsyncStorage.getItem('token');

      if (!token) {
        setMessage(en.common.sessionExpired);
        setLoading(false);
        return;
      }

      const response = await axios.get(`${Config.API_URL}/api/auth/me`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const loggedInUser = response.data.user;

      setUser(loggedInUser);

      await getComplaints();
    } catch (error) {
      console.log('GET USER ERROR:', error);
      setMessage(en.errors.loadFailed);
    } finally {
      setLoading(false);
    }
  };

  // Employees who may work on the selected ticket (mapped to its client,
  // or with access to all tickets). The backend enforces the same rule.
  const getEmployees = async (complaintId: string) => {
    try {
      setLoadingEmployees(true);
      setEmployees([]);
      setEmployeesError('');
      const token = await AsyncStorage.getItem('token');
      if (!token) return;

      const response = await axios.get(
        `${Config.API_URL}/api/complain/${complaintId}/assignable-employees`,
        { headers: { Authorization: `Bearer ${token}` } },
      );

      const rawUsers = Array.isArray(response.data?.employees)
        ? response.data.employees
        : [];

      setEmployees(
        rawUsers
          .map((item: any) => ({
            id: String(item?.id ?? item?._id ?? ''),
            userName: String(item?.userName ?? en.common.unknownUser),
            email: item?.email,
            designation: item?.designation,
          }))
          .filter((item: any) => item.id),
      );
    } catch (error) {
      console.log('GET EMPLOYEES ERROR:', error);
      setEmployees([]);
      setEmployeesError(en.users.loadError);
    } finally {
      setLoadingEmployees(false);
    }
  };

  const assignTicket = async () => {
    if (!selectedComplaint?._id) return;
    const currentAssignee =
      selectedComplaint.assignedEmployeeId ??
      selectedComplaint.assignedEmployee?._id ??
      '';
    if (!selectedEmployeeId && !currentAssignee) {
      Alert.alert(en.tickets.selectEmployee, en.tickets.employeeRequired);
      return;
    }

    try {
      setAssigningTicket(true);
      const token = await AsyncStorage.getItem('token');
      if (!token) {
        Alert.alert(en.common.sessionExpired, '');
        return;
      }

      const response = await axios.patch(
        `${Config.API_URL}/api/complain/${selectedComplaint._id}/assign`,
        { employeeId: selectedEmployeeId || null },
        { headers: { Authorization: `Bearer ${token}` } },
      );

      const updated = response.data?.complaint;
      await getTicketActivity(selectedComplaint._id);
      if (updated) {
        const normalized = normalizeComplaint(updated);
        setComplaints(prev =>
          prev.map(item =>
            item._id === normalized._id ? { ...item, ...normalized } : item,
          ),
        );
        setSelectedComplaint(normalized);
      } else {
        await getComplaints();
      }

      const assigneeName =
        updated?.assignedEmployee?.userName ??
        employees.find(emp => emp.id === selectedEmployeeId)?.userName ??
        'the selected employee';

      Alert.alert(
        selectedEmployeeId
          ? en.tickets.assignedTitle
          : en.tickets.unassignedTitle,
        selectedEmployeeId
          ? en.tickets.assignedMessage(assigneeName)
          : en.tickets.unassignedMessage,
      );
    } catch (error: any) {
      console.log('ASSIGN TICKET ERROR:', error?.response?.data ?? error);
      Alert.alert(en.tickets.assignmentErrorTitle, en.tickets.assignmentError);
    } finally {
      setAssigningTicket(false);
    }
  };

  /* 
     COMPLAINTS
   */

  const getComplaints = async (page = 1, append = false) => {
    // Prevent duplicate requests when the scroll event fires repeatedly.
    if (append && (loadingMoreRef.current || !hasMoreComplaintsRef.current)) {
      return;
    }

    if (append) {
      loadingMoreRef.current = true;
      setLoadingMore(true);
    } else {
      currentPageRef.current = 1;
      hasMoreComplaintsRef.current = true;
      setHasMoreComplaints(true);
    }

    try {
      const token = await AsyncStorage.getItem('token');

      if (!token) {
        setMessage(en.common.sessionExpired);
        return [];
      }

      const response = await axios.get(
        `${Config.API_URL}/api/complain/getcomplain`,
        {
          params: {
            page,
            limit: PAGE_SIZE,
          },
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      const responseComplaints =
        response.data?.complains ?? response.data?.complaint ?? [];

      const normalizedComplaints = Array.isArray(responseComplaints)
        ? responseComplaints.map(normalizeComplaint)
        : [];

      if (append) {
        // Merge by ticket ID so repeated page requests cannot duplicate cards.
        setComplaints(previous => {
          const existingIds = new Set(previous.map(item => item._id));
          const newItems = normalizedComplaints.filter(
            item => !existingIds.has(item._id),
          );
          return [...previous, ...newItems];
        });
      } else {
        setComplaints(normalizedComplaints);
      }

      const pagination = response.data?.pagination;
      const nextPageExists =
        typeof pagination?.hasNextPage === 'boolean'
          ? pagination.hasNextPage
          : normalizedComplaints.length === PAGE_SIZE;

      currentPageRef.current = page;
      hasMoreComplaintsRef.current = nextPageExists;
      setHasMoreComplaints(nextPageExists);
      setMessage('');
      return normalizedComplaints;
    } catch (error) {
      console.log('GET COMPLAINTS ERROR:', error);

      // Keep already-loaded tickets visible if a later page fails.
      if (!append) {
        setMessage(en.tickets.loadError);
      } else {
        Alert.alert(en.tickets.loadMoreErrorTitle, en.tickets.loadMoreError);
      }
    } finally {
      if (append) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  // Fetch the next page when the user approaches the bottom of the list.
  const handleComplaintScroll = ({ nativeEvent }: any) => {
    const { layoutMeasurement, contentOffset, contentSize } = nativeEvent;

    const isNearBottom =
      layoutMeasurement.height + contentOffset.y >= contentSize.height - 300;

    if (
      isNearBottom &&
      hasMoreComplaintsRef.current &&
      !loadingMoreRef.current
    ) {
      getComplaints(currentPageRef.current + 1, true);
    }
  };

  /*
     TICKET ACTIVITY + UPDATE
   */

  const getTicketActivity = async (complaintId: string) => {
    try {
      setLoadingActivities(true);
      setActivityError('');
      const token = await AsyncStorage.getItem('token');

      if (!token) {
        setActivityError(en.common.sessionExpired);
        return;
      }

      const response = await axios.get(
        `${Config.API_URL}/api/complain/${complaintId}/activity`,
        { headers: { Authorization: `Bearer ${token}` } },
      );

      const payload = response.data;
      const rows = Array.isArray(payload)
        ? payload
        : payload?.activity ??
          payload?.activities ??
          payload?.activityLogs ??
          payload?.logs ??
          payload?.data ??
          [];

      setTicketActivities(Array.isArray(rows) ? rows : []);
    } catch (error: any) {
      console.log('GET TICKET ACTIVITY ERROR:', error?.response?.data ?? error);
      setTicketActivities([]);
      setActivityError(
        error?.response?.data?.message || 'Unable to load ticket activity.',
      );
    } finally {
      setLoadingActivities(false);
    }
  };

  const updateStatus = async (
    complaintId: string,
    statusCode: string,
    remark: string,
  ) => {
    const cleanRemark = remark.trim();
    const currentStatus = normalizeComplaintStatus(
      selectedComplaint?.status || '',
    );
    const nextStatus = normalizeComplaintStatus(statusCode || currentStatus);
    const statusChanged = Boolean(nextStatus && nextStatus !== currentStatus);

    if (!statusChanged && !cleanRemark) {
      Alert.alert(
        'Nothing to update',
        'Select a new status or enter a remark.',
      );
      return;
    }

    try {
      setSavingTicketUpdate(true);
      const token = await AsyncStorage.getItem('token');

      if (!token) {
        Alert.alert(en.common.sessionExpired, '');
        return;
      }

      const body: { status?: string; remark?: string } = {};
      if (statusChanged) body.status = nextStatus;
      if (cleanRemark) body.remark = cleanRemark;

      const response = await axios.patch(
        `${Config.API_URL}/api/complain/update-status/${complaintId}`,
        body,
        { headers: { Authorization: `Bearer ${token}` } },
      );

      const updated = response.data?.complaint
        ? normalizeComplaint(response.data.complaint)
        : null;

      const applyUpdate = (complaint: Complaint) =>
        updated
          ? { ...complaint, ...updated }
          : statusChanged
          ? { ...complaint, status: nextStatus }
          : complaint;

      setComplaints(prev =>
        prev.map(complaint =>
          complaint._id === complaintId ? applyUpdate(complaint) : complaint,
        ),
      );

      setSelectedComplaint(prev =>
        prev && prev._id === complaintId ? applyUpdate(prev) : prev,
      );

      setPendingStatusCode('');
      setTicketRemark('');
      await getTicketActivity(complaintId);

      Alert.alert(
        en.common.updated,
        statusChanged
          ? en.tickets.statusUpdated
          : 'Ticket remark added successfully.',
      );
    } catch (error: any) {
      console.log('UPDATE TICKET ERROR:', error?.response?.data ?? error);
      Alert.alert(
        en.common.error,
        error?.response?.data?.message || en.tickets.statusUpdateError,
      );
    } finally {
      setSavingTicketUpdate(false);
    }
  };

  /* 
     REFRESH
   */

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await getComplaints(1, false);
    } finally {
      setRefreshing(false);
    }
  };

  /* 
     DETAILS
   */

  const openComplaintDetails = (complaint: Complaint) => {
    setSelectedComplaint(complaint);
    setSelectedEmployeeId(
      complaint.assignedEmployeeId ?? complaint.assignedEmployee?._id ?? '',
    );
    setPendingStatusCode(normalizeComplaintStatus(complaint.status));
    setTicketRemark('');
    setTicketActivities([]);
    setActivityError('');
    getTicketActivity(complaint._id);

    if (canAssign) {
      getEmployees(complaint._id);
    }
  };

  const closeComplaintDetails = () => {
    setSelectedComplaint(null);
  };

  // Notification navigation sends openTicketId. Search the already loaded
  // tickets first, then load further pages until the requested ticket is found.
  useEffect(() => {
    const requestedId = String(
      route.params?.openTicketId ??
        route.params?.ticketId ??
        route.params?.complaintId ??
        '',
    ).trim();

    if (!requestedId || loading || !user) return;
    if (processedTicketIdRef.current === requestedId) return;

    let cancelled = false;
    processedTicketIdRef.current = requestedId;

    const openRequestedTicket = async () => {
      try {
        let match = complaints.find(item => String(item._id) === requestedId);
        let page = Math.max(1, currentPageRef.current);
        let canContinue = hasMoreComplaintsRef.current;

        // A notification is usually about a ticket created or changed after
        // the list was loaded, so reload the first page before paging on.
        if (!match) {
          const freshItems = await getComplaints(1, false);
          if (cancelled) return;
          match = Array.isArray(freshItems)
            ? freshItems.find(item => String(item._id) === requestedId)
            : undefined;
          page = 1;
          canContinue = hasMoreComplaintsRef.current;
        }

        while (!match && canContinue && !cancelled) {
          page += 1;
          const nextItems = await getComplaints(page, true);
          if (!Array.isArray(nextItems) || nextItems.length === 0) break;
          match = nextItems.find(item => String(item._id) === requestedId);
          canContinue = hasMoreComplaintsRef.current;
        }

        if (cancelled) return;
        if (match) {
          openComplaintDetails(match);
        } else {
          Alert.alert(
            'Ticket unavailable',
            'This ticket could not be found or you do not have access to it.',
          );
        }
      } catch (error) {
        console.log('OPEN NOTIFIED TICKET ERROR:', error);
        if (!cancelled) {
          Alert.alert(
            'Unable to open ticket',
            'Please refresh the ticket list and try again.',
          );
        }
      } finally {
        if (!cancelled) {
          route.setParams?.({
            openTicketId: undefined,
            ticketId: undefined,
            complaintId: undefined,
          });
        }
      }
    };

    openRequestedTicket();
    return () => {
      cancelled = true;
    };
    // Re-run when the first page or route params become available.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    route.params?.openTicketId,
    route.params?.ticketId,
    route.params?.complaintId,
    loading,
    user,
  ]);

  /* 
     ATTACHMENTS
   */

  const openAttachments = (complaint: Complaint) => {
    if (!complaint.image || complaint.image.length === 0) {
      Alert.alert(en.tickets.attachments, en.tickets.noAttachments);
      return;
    }

    const images = complaint.image.map(item => item.url);

    setAttachmentImages(images);
    setAttachmentModalVisible(true);
  };

  const closeAttachments = () => {
    setAttachmentModalVisible(false);
    setAttachmentImages([]);
  };

  const openImage = (imageUrl: string) => {
    setSelectedImage(imageUrl);
  };

  const closeImage = () => {
    setSelectedImage(null);
  };

  /* 
     FILTER
   */

  const handleFilter = () => {
    setOpenFilter(true);
  };

  const clearFilters = () => {
    setSoftwareFilter('all');
    setOrgTypeFilter('all');
    setStatusFilter('all');
    setDateFilter('all');
    setCustomFrom(null);
    setCustomTo(null);

    // A client's organisation filter is fixed to their own organisation.
    if (user?.role?.toLowerCase() !== 'client') {
      setorganisationFilter('all');
    }
  };

  // Keep the notification badge in sync with the server.
  // The unread endpoint is the source of truth, so reading a notification
  // removes the dot as soon as this screen becomes active again.
  const checkUnreadNotifications = useCallback(async () => {
    try {
      const token = await AsyncStorage.getItem('token');

      if (!token) {
        setHasUnreadNotifications(false);
        return;
      }

      const response = await axios.get(
        `${Config.API_URL}/api/notification/unread`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      const payload = response.data;
      const unreadItems = Array.isArray(payload)
        ? payload
        : Array.isArray(payload?.notifications)
        ? payload.notifications
        : Array.isArray(payload?.unread)
        ? payload.unread
        : Array.isArray(payload?.data)
        ? payload.data
        : null;

      let unreadCount = 0;

      if (typeof payload?.unreadCount === 'number') {
        unreadCount = payload.unreadCount;
      } else if (typeof payload?.count === 'number') {
        unreadCount = payload.count;
      } else if (typeof payload?.totalUnread === 'number') {
        unreadCount = payload.totalUnread;
      } else if (unreadItems) {
        unreadCount = unreadItems.filter((item: any) => {
          // The /unread endpoint normally returns only unread items.
          // Also support APIs that return a mixed notification list.
          if (typeof item?.isRead === 'boolean') return !item.isRead;
          if (typeof item?.read === 'boolean') return !item.read;
          if (item?.readAt) return false;
          return true;
        }).length;
      } else if (typeof payload?.hasUnread === 'boolean') {
        setHasUnreadNotifications(payload.hasUnread);
        return;
      }

      setHasUnreadNotifications(unreadCount > 0);
    } catch (error: any) {
      console.log(
        'UNREAD NOTIFICATION CHECK ERROR:',
        error?.response?.data ?? error,
      );
      // Keep the last known badge state if the network request fails.
    }
  }, []);

  // Always call the latest getComplaints from focus/push handlers.
  const getComplaintsRef = useRef(getComplaints);
  getComplaintsRef.current = getComplaints;
  const hasFocusedOnceRef = useRef(false);

  // Refresh when ComplainPage gains focus (including after returning from
  // the Notification screen or the New Ticket tab). The first focus is
  // skipped because getUser() already loads the list on mount.
  useFocusEffect(
    useCallback(() => {
      checkUnreadNotifications();

      if (hasFocusedOnceRef.current) {
        getComplaintsRef.current(1, false);
      }
      hasFocusedOnceRef.current = true;
    }, [checkUnreadNotifications]),
  );

  // Refresh immediately for foreground push notifications. If the app was
  // backgrounded, the focus refresh above checks the server when it returns.
  useEffect(() => {
    const messagingInstance = getMessaging();

    const unsubscribe = onMessage(messagingInstance, async () => {
      await checkUnreadNotifications();
      await getComplaintsRef.current(1, false);
    });

    return unsubscribe;
  }, [checkUnreadNotifications]);

  const handleNotification = () => {
    navigation.navigate('Notification');
  };
  const handleCompanyCalendar = () => {
    navigation.navigate('CompanyCalendar', { user });
  };
  /* 
     STATUS
   */

  const getStatusLabel = (status: string) => getStatusName(status, statuses);

  const getStatusStyle = (status: string) => ({
    backgroundColor: getStatusColor(status) + '22',
  });

  const getStatusDotStyle = (status: string) => ({
    backgroundColor: getStatusColor(status),
  });

  /* 
     MODULE ICON
   */

  const getModuleIcon = (module: string) => {
    const value = module?.toLowerCase() || '';

    if (value.includes('opd')) {
      return '✚';
    }

    if (value.includes('ipd')) {
      return '▰';
    }

    if (value.includes('lab')) {
      return '⌬';
    }

    if (value.includes('billing')) {
      return '▤';
    }

    if (value.includes('user')) {
      return '●';
    }

    return '▦';
  };

  const getModuleStyle = (module: string) => {
    const value = module?.toLowerCase() || '';

    if (value.includes('opd')) {
      return styles.moduleIconPurple;
    }

    if (value.includes('ipd')) {
      return styles.moduleIconCoral;
    }

    if (value.includes('lab')) {
      return styles.moduleIconGreen;
    }

    if (value.includes('billing')) {
      return styles.moduleIconBlue;
    }

    return styles.moduleIconPurple;
  };

  /* 
     DATE
   */

  const formatDate = (date: string) => {
    return new Date(date).toLocaleDateString(undefined, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const formatTime = (date: string) => {
    return new Date(date).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  /* 
     STATISTICS
   */

  // The overview always reflects every ticket the user can access; the
  // list filters only narrow the list below it.
  const totalTickets = complaints.length;

  const pendingTickets = complaints.filter(item =>
    OPEN_STATUSES.includes(normalizeComplaintStatus(item.status)),
  ).length;

  const progressTickets = complaints.filter(
    item => normalizeComplaintStatus(item.status) === 'in-progress',
  ).length;

  const resolvedTickets = complaints.filter(item =>
    COMPLETED_STATUSES.includes(normalizeComplaintStatus(item.status)),
  ).length;

  const resolvedPercent =
    totalTickets > 0 ? Math.round((resolvedTickets / totalTickets) * 100) : 0;
  const pendingPercent =
    totalTickets > 0 ? (pendingTickets / totalTickets) * 100 : 0;
  const progressPercent =
    totalTickets > 0 ? (progressTickets / totalTickets) * 100 : 0;
  const resolvedBarPercent =
    totalTickets > 0 ? (resolvedTickets / totalTickets) * 100 : 0;

  const isAdmin = user?.role?.toLowerCase() === 'admin';
  const isEmployee = user?.role?.toLowerCase() === 'employee';
  const canAssign = isAdmin || Boolean(user?.permissions?.canAssignTickets);
  // Staff without "view all tickets" (e.g. Developers) only see tickets
  // assigned to them, so the heading must not say "All tickets".
  const canViewAllTickets =
    isAdmin || Boolean(user?.permissions?.canViewAllTickets);

  /* 
     LOADING
   */

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <View style={styles.loadingIcon}>
          <Text style={styles.loadingIconText}>✓</Text>
        </View>

        <Text style={styles.loadingTitle}>{en.tickets.loadingTitle}</Text>

        <Text style={styles.loadingText}>{en.tickets.loadingDescription}</Text>

        <ActivityIndicator
          size="small"
          color={theme.primary}
          style={{ marginTop: 18 }}
        />
      </View>
    );
  }

  return (
    <>
      <SafeAreaView
        style={[
          styles.container,
          {
            flex: 1,
            backgroundColor: isDarkMode ? theme.background : '#93a5e3',
          },
        ]}
        edges={['top', 'left', 'right']}
      >
        <ScrollView
          style={{ backgroundColor: theme.background }}
          contentContainerStyle={
            isAdmin ? styles.adminContent : styles.clientContent
          }
          showsVerticalScrollIndicator={false}
          onScroll={handleComplaintScroll}
          scrollEventThrottle={400}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={theme.primary}
            />
          }
        >
          {/* HEADER */}
          <View
            style={[
              styles.headerBackground,
              {
                backgroundColor: isDarkMode ? theme.background : '#93a5e3',
              },
            ]}
          >
            <View style={styles.pageHeader}>
              <View style={styles.headerTopRow}>
                <View style={styles.headerTextContainer}>
                  <Text style={styles.eyebrow}>
                    {isAdmin || isEmployee
                      ? en.tickets.staffEyebrow
                      : en.tickets.clientEyebrow}
                  </Text>

                  <Text style={styles.title}>
                    {(isAdmin || isEmployee) && canViewAllTickets
                      ? en.tickets.title
                      : en.tickets.myTickets}
                  </Text>

                  <Text style={styles.subtitle}>
                    {isEmployee && !canViewAllTickets
                      ? en.tickets.assignedToYouSubtitle
                      : isAdmin || isEmployee
                      ? `Manage support requests from ${
                          user?.organisation?.name ||
                          en.common.yourOrganisations
                        }`
                      : en.tickets.clientSubtitle}
                  </Text>
                </View>

                {(isAdmin || isEmployee) && (
                  <TouchableOpacity
                    style={styles.notificationButton}
                    activeOpacity={0.8}
                    onPress={handleCompanyCalendar}
                    accessibilityLabel={en.calendar.openAccessibility}
                  >
                    <Ionicons
                      name="calendar-outline"
                      size={21}
                      color={theme.text}
                    />
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={styles.notificationButton}
                  activeOpacity={0.75}
                  onPress={handleNotification}
                  accessibilityLabel={en.notifications.openAccessibility}
                >
                  <Ionicons
                    name="notifications-outline"
                    size={21}
                    color={theme.text}
                  />
                  {hasUnreadNotifications && (
                    <View style={styles.notificationDot} />
                  )}
                </TouchableOpacity>
              </View>

              {isEmployee && (
                <View style={styles.attendanceContainer}>
                  <AttendanceToggle />
                </View>
              )}
            </View>
          </View>

          {/* =================================================
              STATS
          ================================================= */}

          <View
            style={{
              width: '100%',
              backgroundColor: theme.white || '#FFFFFF',
              borderRadius: 22,
              padding: 18,
              borderWidth: 1,
              borderColor: theme.border || '#E9E5EF',
              marginTop: 12,
              marginBottom: 10,
              shadowColor: '#17131D',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: 0.045,
              shadowRadius: 12,
              elevation: 2,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <View>
                <Text
                  style={{
                    fontSize: 10,
                    fontWeight: '800',
                    letterSpacing: 1.5,
                    color: theme.muted || '#8A8494',
                    marginBottom: 5,
                  }}
                >
                  {en.tickets.overviewEyebrow}
                </Text>
                <Text
                  style={{
                    fontSize: 18,
                    lineHeight: 24,
                    fontWeight: '800',
                    color: theme.ink || theme.text || '#211C2A',
                  }}
                >
                  {en.tickets.resolutionProgress}
                </Text>
              </View>
              <View
                style={{
                  width: 43,
                  height: 43,
                  borderRadius: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: theme.primarySoft || '#F0EAFE',
                }}
              >
                <Ionicons
                  name="analytics-outline"
                  size={22}
                  color={theme.primary}
                />
              </View>
            </View>

            {/* TICKET STATUS GRAPH */}
            <View style={{ marginTop: 24, marginBottom: 8 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 18,
                }}
              >
                <View>
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: '800',
                      color: theme.ink || theme.text || '#211C2A',
                    }}
                  >
                    {en.tickets.breakdown}
                  </Text>
                  <Text
                    style={{
                      fontSize: 11,
                      color: theme.muted || '#8A8494',
                      marginTop: 4,
                    }}
                  >
                    {en.tickets.byCurrentStatus}
                  </Text>
                </View>

                <View
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: 10,
                    backgroundColor: theme.primarySoft || '#F0EAFE',
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: theme.primary,
                    }}
                  >
                    {totalTickets} total
                  </Text>
                </View>
              </View>

              <View
                accessibilityRole="image"
                accessibilityLabel={`Ticket breakdown chart. ${pendingTickets} pending, ${progressTickets} in progress, ${resolvedTickets} completed.`}
                style={{
                  height: 150,
                  flexDirection: 'row',
                  alignItems: 'flex-end',
                  justifyContent: 'space-around',
                  paddingTop: 8,
                }}
              >
                {[
                  {
                    label: en.tickets.pending,
                    count: pendingTickets,
                    color: theme.orange || '#D99024',
                  },
                  {
                    label: en.tickets.inProgress,
                    count: progressTickets,
                    color: theme.blue || '#6551C9',
                  },
                  {
                    label: en.tickets.completed,
                    count: resolvedTickets,
                    color: theme.green || '#23845D',
                  },
                ].map(item => {
                  const maxCount = Math.max(
                    pendingTickets,
                    progressTickets,
                    resolvedTickets,
                    1,
                  );
                  const barHeight =
                    item.count > 0
                      ? Math.max((item.count / maxCount) * 92, 8)
                      : 4;

                  return (
                    <View
                      key={item.label}
                      style={{
                        flex: 1,
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        height: '100%',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 14,
                          fontWeight: '800',
                          color: theme.ink || theme.text || '#211C2A',
                          marginBottom: 8,
                        }}
                      >
                        {item.count}
                      </Text>

                      <View
                        style={{
                          width: 34,
                          height: barHeight,
                          backgroundColor: item.color,
                          borderRadius: 10,
                          opacity: item.count === 0 ? 0.35 : 1,
                        }}
                      />

                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 10,
                          fontWeight: '700',
                          color: theme.muted || '#8A8494',
                          marginTop: 9,
                          textAlign: 'center',
                        }}
                      >
                        {item.label}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>

            <View
              style={{
                height: 1,
                backgroundColor: theme.divider || theme.border || '#E9E5EF',
                marginTop: 22,
                marginBottom: 17,
              }}
            />

            <View style={{ flexDirection: 'row', alignItems: 'stretch' }}>
              <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 5 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    marginBottom: 10,
                  }}
                >
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 4,
                      backgroundColor: theme.orange || '#D99024',
                    }}
                  />
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: '700',
                      color: theme.muted || '#8A8494',
                      flexShrink: 1,
                    }}
                  >
                    {en.tickets.pending}
                  </Text>
                </View>
                <Text
                  style={{
                    fontSize: 23,
                    lineHeight: 29,
                    fontWeight: '800',
                    color: theme.ink || theme.text || '#211C2A',
                  }}
                >
                  {pendingTickets}
                </Text>
                <Text
                  style={{
                    fontSize: 9,
                    lineHeight: 14,
                    color: theme.muted || '#8A8494',
                    marginTop: 3,
                  }}
                >
                  {en.tickets.awaitingAction}
                </Text>
              </View>

              <View
                style={{
                  width: 1,
                  backgroundColor: theme.divider || theme.border || '#E9E5EF',
                  marginHorizontal: 5,
                }}
              />

              <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 5 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    marginBottom: 10,
                  }}
                >
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 4,
                      backgroundColor: theme.blue || '#6551C9',
                    }}
                  />
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: '700',
                      color: theme.muted || '#8A8494',
                      flexShrink: 1,
                    }}
                  >
                    {en.tickets.inProgress}
                  </Text>
                </View>
                <Text
                  style={{
                    fontSize: 23,
                    lineHeight: 29,
                    fontWeight: '800',
                    color: theme.ink || theme.text || '#211C2A',
                  }}
                >
                  {progressTickets}
                </Text>
                <Text
                  style={{
                    fontSize: 9,
                    lineHeight: 14,
                    color: theme.muted || '#8A8494',
                    marginTop: 3,
                  }}
                >
                  {en.tickets.beingHandled}
                </Text>
              </View>

              <View
                style={{
                  width: 1,
                  backgroundColor: theme.divider || theme.border || '#E9E5EF',
                  marginHorizontal: 5,
                }}
              />

              <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 5 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    marginBottom: 10,
                  }}
                >
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 4,
                      backgroundColor: theme.green || '#23845D',
                    }}
                  />
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: '700',
                      color: theme.muted || '#8A8494',
                      flexShrink: 1,
                    }}
                  >
                    {en.tickets.completed}
                  </Text>
                </View>
                <Text
                  style={{
                    fontSize: 23,
                    lineHeight: 29,
                    fontWeight: '800',
                    color: theme.ink || theme.text || '#211C2A',
                  }}
                >
                  {resolvedTickets}
                </Text>
                <Text
                  style={{
                    fontSize: 9,
                    lineHeight: 14,
                    color: theme.muted || '#8A8494',
                    marginTop: 3,
                  }}
                >
                  {en.tickets.successfullyClosed}
                </Text>
              </View>
            </View>
          </View>

          {/* =================================================
              MESSAGE
          ================================================= */}

          {message ? (
            <View style={styles.errorBox}>
              <View style={styles.errorIconCircle}>
                <Text style={styles.errorIcon}>!</Text>
              </View>

              <Text style={styles.errorText}>{message}</Text>
            </View>
          ) : null}

          {/* =================================================
              SECTION HEADER
          ================================================= */}

          {/* SECTION HEADER — kept visible whenever tickets exist so the
              filter stays reachable even when nothing matches it. */}
          {complaints.length > 0 && (
            <View style={styles.sectionHeader}>
              <View style={styles.sectionHeaderText}>
                <Text style={styles.sectionTitle}>{en.tickets.recent}</Text>
                <Text style={styles.sectionSubtitle}>
                  {en.tickets.tapForDetails}
                </Text>
              </View>

              <View style={styles.sectionHeaderActions}>
                <View style={styles.ticketCountBadge}>
                  <Text style={styles.ticketCountText}>
                    {displayComplain.length}
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.filterButton}
                  activeOpacity={0.85}
                  onPress={handleFilter}
                  accessibilityLabel={en.tickets.filterAccessibility}
                >
                  <Ionicons
                    name="options-outline"
                    size={20}
                    color={theme.primary}
                  />
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* =================================================
              EMPTY
          ================================================= */}

          {displayComplain.length === 0 ? (
            <View style={styles.emptyBox}>
              <View style={styles.emptyIconContainer}>
                <Text style={styles.emptyIcon}>✓</Text>
              </View>

              <Text style={styles.emptyTitle}>{en.tickets.empty}</Text>

              <Text style={styles.emptyText}>
                {complaints.length > 0
                  ? en.tickets.noMatchingFilters
                  : isAdmin || isEmployee
                  ? en.tickets.noStaffTickets
                  : en.tickets.noClientTickets}
              </Text>

              {complaints.length > 0 && (
                <TouchableOpacity
                  style={[
                    styles.premiumAssignButton,
                    { marginTop: 18, paddingHorizontal: 28 },
                  ]}
                  activeOpacity={0.85}
                  onPress={clearFilters}
                  accessibilityRole="button"
                >
                  <Text style={styles.premiumAssignButtonText}>
                    {en.common.clearFilters}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <View style={styles.ticketList}>
              {displayComplain.map((complaint, index) => (
                <TouchableOpacity
                  key={complaint._id}
                  activeOpacity={0.9}
                  style={styles.ticketCard}
                  onPress={() => openComplaintDetails(complaint)}
                >
                  {/* CARD TOP */}

                  <View style={styles.ticketTopRow}>
                    <View style={styles.ticketNumber}>
                      <Text style={styles.ticketNumberText}>
                        #{String(index + 1).padStart(2, '0')}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.statusBadge,
                        getStatusStyle(complaint.status),
                      ]}
                    >
                      <View
                        style={[
                          styles.statusDot,
                          getStatusDotStyle(complaint.status),
                        ]}
                      />

                      <Text style={styles.statusBadgeText}>
                        {getStatusLabel(complaint.status)}
                      </Text>
                    </View>
                  </View>

                  {/* MODULE */}

                  <View style={styles.ticketTitleRow}>
                    <View
                      style={[
                        styles.moduleIcon,
                        getModuleStyle(complaint.module),
                      ]}
                    >
                      <Text style={styles.moduleIconText}>
                        {getModuleIcon(complaint.module)}
                      </Text>
                    </View>

                    <View style={styles.moduleTextContainer}>
                      <Text style={styles.ticketModule} numberOfLines={1}>
                        {complaint.module}
                      </Text>

                      <View style={styles.dateRow}>
                        <Text style={styles.ticketDate}>
                          {formatDate(complaint.createdAt)}
                        </Text>

                        <View style={styles.dateDot} />

                        <Text style={styles.ticketDate}>
                          {formatTime(complaint.createdAt)}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.chevronContainer}>
                      <Text style={styles.chevron}>›</Text>
                    </View>
                  </View>

                  {/* PROBLEM */}

                  <Text style={styles.ticketProblem} numberOfLines={2}>
                    {complaint.problem}
                  </Text>

                  {/* META */}

                  <View style={styles.ticketMetaRow}>
                    {(isAdmin || isEmployee) && (
                      <>
                        <View style={styles.metaItem}>
                          <Text style={styles.metaIcon}>●</Text>

                          <Text style={styles.metaText} numberOfLines={1}>
                            {complaint.user?.userName || en.common.unknownUser}
                          </Text>
                        </View>

                        <View style={styles.metaDivider} />
                      </>
                    )}

                    <View style={styles.metaItem}>
                      <Text style={styles.metaIcon}>⌂</Text>

                      <Text style={styles.metaText} numberOfLines={1}>
                        {complaint.organisation?.name ||
                          en.common.unknownOrganisation}
                      </Text>
                    </View>
                    <View style={styles.metaDivider} />

                    <View style={styles.metaItem}>
                      <Text style={styles.metaIcon}>⌂</Text>

                      <Text style={styles.metaText} numberOfLines={1}>
                        {complaint.organisation?.orgType ||
                          en.common.unknownType}
                      </Text>
                    </View>

                    {complaint.image && complaint.image.length > 0 && (
                      <>
                        <View style={styles.metaDivider} />

                        <View style={styles.attachmentMiniBadge}>
                          <Text style={styles.attachmentMiniIcon}>▧</Text>

                          <Text style={styles.attachmentMiniText}>
                            {complaint.image.length}
                          </Text>
                        </View>
                      </>
                    )}
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* INFINITE SCROLL FOOTER */}
          {displayComplain.length > 0 && (
            <View
              style={{
                minHeight: 58,
                alignItems: 'center',
                justifyContent: 'center',
                paddingVertical: 14,
              }}
            >
              {loadingMore ? (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <ActivityIndicator size="small" color={theme.primary} />
                  <Text
                    style={{
                      marginLeft: 9,
                      color: theme.muted || theme.text,
                      fontSize: 12,
                      fontWeight: '600',
                    }}
                  >
                    {en.tickets.loadingMore}
                  </Text>
                </View>
              ) : hasMoreComplaints ? (
                <Text
                  style={{
                    color: theme.muted || theme.text,
                    fontSize: 11,
                  }}
                >
                  {en.tickets.scrollToLoadMore}
                </Text>
              ) : complaints.length > 0 ? (
                <Text
                  style={{
                    color: theme.muted || theme.text,
                    fontSize: 11,
                  }}
                >
                  {en.common.endOfList}
                </Text>
              ) : null}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>

      {/* 
          FILTER MODAL
       */}

      <Modal
        visible={openFilter}
        transparent
        animationType="slide"
        onRequestClose={() => setOpenFilter(false)}
      >
        <View style={styles.filterOverlay}>
          <View style={styles.filterContainer}>
            <View style={styles.modalHandle} />

            <Filter
              role={user?.role}
              clientorganisation={user?.organisation?.name}
              organisations={getOrganisations()}
              softwareFilter={softwareFilter}
              setSoftwareFilter={setSoftwareFilter}
              organisationFilter={organisationFilter}
              setorganisationFilter={setorganisationFilter}
              orgTypeFilter={orgTypeFilter}
              setOrgTypeFilter={setOrgTypeFilter}
              statusFilter={statusFilter}
              setStatusFilter={setStatusFilter}
              sortFilter={sortFilter}
              setSortFilter={setSortFilter}
              statuses={statuses}
              modules={[
                ...new Set(complaints.map(item => item.module).filter(Boolean)),
              ].sort()}
              dateFilter={dateFilter}
              setDateFilter={setDateFilter}
              customFrom={customFrom}
              setCustomFrom={setCustomFrom}
              customTo={customTo}
              setCustomTo={setCustomTo}
              onClose={() => setOpenFilter(false)}
              onApply={() => setOpenFilter(false)}
            />
          </View>
        </View>
      </Modal>

      {/* 
          DETAILS MODAL
       */}

      <Modal
        visible={selectedComplaint !== null}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={closeComplaintDetails}
      >
        <View style={styles.premiumOverlay}>
          <View style={styles.premiumSheet}>
            {/* COMPACT TOP BAR */}
            <View style={styles.premiumTop}>
              <View style={styles.premiumGrabber} />
              <View style={styles.premiumTopRow}>
                <View>
                  <Text style={styles.premiumOverline}>
                    {en.tickets.supportDesk}
                  </Text>
                  <Text style={styles.premiumTopTitle}>
                    {en.tickets.details}
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={closeComplaintDetails}
                  style={styles.premiumClose}
                  activeOpacity={0.7}
                >
                  <Ionicons name="close" size={21} color={theme.text} />
                </TouchableOpacity>
              </View>
            </View>

            <ScrollView
              style={styles.premiumScroll}
              contentContainerStyle={styles.premiumScrollContent}
              showsVerticalScrollIndicator={false}
            >
              {selectedComplaint && (
                <>
                  {/* TICKET IDENTITY */}
                  <View style={styles.premiumIdentity}>
                    <View
                      style={[
                        styles.premiumModuleIcon,
                        getModuleStyle(selectedComplaint.module || ''),
                      ]}
                    >
                      <Text style={styles.detailsModuleIconText}>
                        {getModuleIcon(selectedComplaint.module || '')}
                      </Text>
                    </View>

                    <View style={styles.premiumIdentityText}>
                      <Text style={styles.premiumModuleName}>
                        {selectedComplaint.module || en.tickets.generalTicket}
                      </Text>
                      <Text style={styles.premiumTicketId}>
                        {`${en.tickets.ticketPrefix}`}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.premiumStatusChip,
                        getStatusStyle(selectedComplaint.status),
                      ]}
                    >
                      <View
                        style={[
                          styles.largeStatusDot,
                          getStatusDotStyle(selectedComplaint.status),
                        ]}
                      />
                      <Text style={styles.premiumStatusText}>
                        {getStatusLabel(selectedComplaint.status)}
                      </Text>
                    </View>
                  </View>

                  {/* PROBLEM FIRST — HERO SECTION */}
                  <View style={styles.premiumProblem}>
                    <View style={styles.premiumProblemHeading}>
                      <Text style={styles.premiumOverline}>
                        {en.tickets.reportedIssue}
                      </Text>
                      <Ionicons
                        name="document-text-outline"
                        size={19}
                        color={theme.primary}
                      />
                    </View>

                    <Text style={styles.premiumProblemTitle}>
                      {en.tickets.whatNeedsAttention}
                    </Text>

                    <Text style={styles.premiumProblemDescription}>
                      {selectedComplaint.problem || en.tickets.noDescription}
                    </Text>

                    <View style={styles.premiumDateRow}>
                      <Ionicons
                        name="calendar-outline"
                        size={15}
                        color={'#898692'}
                      />
                      <Text style={styles.premiumDateText}>
                        {`${en.tickets.reported} ${formatDate(
                          selectedComplaint.createdAt,
                        )}`}
                      </Text>
                      <View style={styles.premiumDateDot} />
                      <Text style={styles.premiumDateText}>
                        {formatTime(selectedComplaint.createdAt)}
                      </Text>
                    </View>
                  </View>

                  {/* ATTACHMENTS — RIGHT AFTER DESCRIPTION */}
                  <View style={styles.premiumSection}>
                    <View style={styles.premiumSectionHeading}>
                      <View>
                        <Text style={styles.premiumSectionTitle}>
                          {en.tickets.attachments}
                        </Text>
                        <Text style={styles.premiumSectionHint}>
                          {en.tickets.attachmentDescription}
                        </Text>
                      </View>

                      <View style={styles.premiumCount}>
                        <Text style={styles.premiumCountText}>
                          {selectedComplaint.image?.length || 0}
                        </Text>
                      </View>
                    </View>

                    {selectedComplaint.image?.length > 0 ? (
                      <TouchableOpacity
                        style={styles.premiumAttachment}
                        activeOpacity={0.8}
                        onPress={() => openAttachments(selectedComplaint)}
                      >
                        <View style={styles.premiumAttachmentIcon}>
                          <Ionicons
                            name="images-outline"
                            size={23}
                            color={theme.primary}
                          />
                        </View>

                        <View style={styles.premiumAttachmentInfo}>
                          <Text style={styles.premiumAttachmentTitle}>
                            {en.tickets.viewAttachments}
                          </Text>
                          <Text style={styles.premiumSectionHint}>
                            {selectedComplaint.image.length}{' '}
                            {selectedComplaint.image.length === 1
                              ? en.tickets.imageAttached
                              : en.tickets.imagesAttached}
                          </Text>
                        </View>

                        <Ionicons
                          name="open-outline"
                          size={20}
                          color={theme.text}
                        />
                      </TouchableOpacity>
                    ) : (
                      <View style={styles.premiumNoAttachment}>
                        <Ionicons
                          name="image-outline"
                          size={20}
                          color={'#898692'}
                        />
                        <Text style={styles.premiumSectionHint}>
                          {en.tickets.noAttachments}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* PROGRESS — MINIMAL TIMELINE */}
                  <View style={styles.premiumSection}>
                    <View style={styles.premiumSectionHeading}>
                      <View>
                        <Text style={styles.premiumSectionTitle}>
                          {en.tickets.resolutionProgress}
                        </Text>
                        <Text style={styles.premiumSectionHint}>
                          {en.tickets.fromSubmission}
                        </Text>
                      </View>
                      <Ionicons
                        name="git-branch-outline"
                        size={20}
                        color={theme.primary}
                      />
                    </View>

                    <View style={styles.premiumProgressTrack}>
                      <View style={styles.premiumProgressStep}>
                        <View
                          style={[
                            styles.premiumProgressIcon,
                            styles.premiumProgressDone,
                          ]}
                        >
                          <Ionicons
                            name="checkmark"
                            size={15}
                            color="#FFFFFF"
                          />
                        </View>
                        <View style={styles.premiumProgressCopy}>
                          <Text style={styles.premiumProgressTitle}>
                            {en.tickets.submitted}
                          </Text>
                          <Text style={styles.premiumSectionHint}>
                            {en.tickets.ticketReceived}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.premiumProgressConnector} />

                      <View style={styles.premiumProgressStep}>
                        <View
                          style={[
                            styles.premiumProgressIcon,
                            ['in-progress', ...COMPLETED_STATUSES].includes(
                              normalizeComplaintStatus(
                                selectedComplaint.status,
                              ),
                            )
                              ? styles.premiumProgressDone
                              : styles.premiumProgressPending,
                          ]}
                        >
                          {['in-progress', ...COMPLETED_STATUSES].includes(
                            normalizeComplaintStatus(selectedComplaint.status),
                          ) && (
                            <Ionicons
                              name="checkmark"
                              size={15}
                              color="#FFFFFF"
                            />
                          )}
                        </View>
                        <View style={styles.premiumProgressCopy}>
                          <Text style={styles.premiumProgressTitle}>
                            {en.tickets.inProgress}
                          </Text>
                          <Text style={styles.premiumSectionHint}>
                            {en.tickets.ourTeamWorking}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.premiumProgressConnector} />

                      <View style={styles.premiumProgressStep}>
                        <View
                          style={[
                            styles.premiumProgressIcon,
                            COMPLETED_STATUSES.includes(
                              normalizeComplaintStatus(
                                selectedComplaint.status,
                              ),
                            )
                              ? styles.premiumProgressDone
                              : styles.premiumProgressPending,
                          ]}
                        >
                          {COMPLETED_STATUSES.includes(
                            normalizeComplaintStatus(selectedComplaint.status),
                          ) && (
                            <Ionicons
                              name="checkmark"
                              size={15}
                              color="#FFFFFF"
                            />
                          )}
                        </View>
                        <View style={styles.premiumProgressCopy}>
                          <Text style={styles.premiumProgressTitle}>
                            {normalizeComplaintStatus(
                              selectedComplaint.status,
                            ) === 'cancelled'
                              ? en.tickets.cancelled
                              : en.tickets.completed}
                          </Text>
                          <Text style={styles.premiumSectionHint}>
                            {[...COMPLETED_STATUSES, 'cancelled'].includes(
                              normalizeComplaintStatus(
                                selectedComplaint.status,
                              ),
                            )
                              ? getStatusLabel(selectedComplaint.status)
                              : en.tickets.ticketCompleted}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>

                  {/* TICKET ACTIVITY HISTORY */}
                  <View style={styles.premiumSection}>
                    <View style={styles.premiumSectionHeading}>
                      <View>
                        <Text style={styles.premiumSectionTitle}>
                          Activity history
                        </Text>
                        <Text style={styles.premiumSectionHint}>
                          Every status change, remark and assignment is recorded
                          here
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => getTicketActivity(selectedComplaint._id)}
                        activeOpacity={0.75}
                        style={{ padding: 6 }}
                        disabled={loadingActivities}
                      >
                        <Ionicons
                          name="refresh-outline"
                          size={20}
                          color={theme.primary}
                        />
                      </TouchableOpacity>
                    </View>

                    {loadingActivities ? (
                      <ActivityIndicator
                        color={theme.primary}
                        style={{ paddingVertical: 18 }}
                      />
                    ) : activityError ? (
                      <View style={styles.premiumEmpty}>
                        <Text style={styles.premiumSectionHint}>
                          {activityError}
                        </Text>
                        <TouchableOpacity
                          onPress={() =>
                            getTicketActivity(selectedComplaint._id)
                          }
                          style={{ marginTop: 10 }}
                        >
                          <Text style={styles.premiumRetry}>Retry</Text>
                        </TouchableOpacity>
                      </View>
                    ) : ticketActivities.length === 0 ? (
                      <View style={styles.premiumEmpty}>
                        <Text style={styles.premiumSectionHint}>
                          No activity has been recorded yet.
                        </Text>
                      </View>
                    ) : (
                      <View style={{ paddingTop: 4 }}>
                        {ticketActivities.map((activity, index) => {
                          const actorName =
                            activity.actor?.userName ||
                            activity.actor?.name ||
                            'Unknown user';
                          const oldStatus = activity.previousStatus
                            ? getStatusLabel(activity.previousStatus)
                            : '';
                          const newStatus = activity.newStatus
                            ? getStatusLabel(activity.newStatus)
                            : '';

                          return (
                            <View
                              key={
                                activity.id || `${activity.createdAt}-${index}`
                              }
                              style={{
                                flexDirection: 'row',
                                marginBottom:
                                  index === ticketActivities.length - 1
                                    ? 0
                                    : 17,
                              }}
                            >
                              <View style={{ width: 30, alignItems: 'center' }}>
                                <View
                                  style={{
                                    width: 11,
                                    height: 11,
                                    borderRadius: 6,
                                    marginTop: 4,
                                    backgroundColor: theme.primary,
                                  }}
                                />
                                {index !== ticketActivities.length - 1 && (
                                  <View
                                    style={{
                                      width: 1,
                                      flex: 1,
                                      minHeight: 38,
                                      marginTop: 5,
                                      backgroundColor:
                                        theme.border || '#E7E1D8',
                                    }}
                                  />
                                )}
                              </View>

                              <View
                                style={{
                                  flex: 1,
                                  padding: 12,
                                  borderRadius: 13,
                                  backgroundColor: theme.white,
                                  borderWidth: 1,
                                  borderColor: theme.border || '#E7E1D8',
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 13,
                                    fontWeight: '700',
                                    color: theme.text,
                                  }}
                                >
                                  {actorName}
                                  {activity.actor?.designation
                                    ? ` · ${activity.actor.designation}`
                                    : ''}
                                </Text>
                                {!!(oldStatus || newStatus) && (
                                  <Text
                                    style={{
                                      marginTop: 5,
                                      fontSize: 12,
                                      lineHeight: 18,
                                      color: theme.text,
                                    }}
                                  >
                                    {oldStatus
                                      ? `${oldStatus} → ${newStatus}`
                                      : `Status set to ${newStatus}`}
                                  </Text>
                                )}
                                {!!activity.remark && (
                                  <Text
                                    style={{
                                      marginTop: 6,
                                      fontSize: 13,
                                      lineHeight: 19,
                                      color: theme.text,
                                    }}
                                  >
                                    {activity.remark}
                                  </Text>
                                )}
                                <Text
                                  style={{
                                    marginTop: 8,
                                    fontSize: 10,
                                    color: theme.muted || '#8A8494',
                                  }}
                                >
                                  {formatDate(activity.createdAt)} ·{' '}
                                  {formatTime(activity.createdAt)}
                                </Text>
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </View>

                  {/* MANAGEMENT — ROLE RESTRICTIONS PRESERVED */}
                  {(isAdmin || isEmployee) && (
                    <View style={styles.premiumSection}>
                      <View style={styles.premiumSectionHeading}>
                        <View>
                          <Text style={styles.premiumSectionTitle}>
                            {en.tickets.manageTicket}
                          </Text>
                          <Text style={styles.premiumSectionHint}>
                            {en.tickets.updateWorkflow}
                          </Text>
                        </View>
                        <View style={styles.premiumRoleTag}>
                          <Text style={styles.premiumRoleTagText}>
                            {isAdmin ? en.common.admin : en.common.employee}
                          </Text>
                        </View>
                      </View>

                      <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => setActiveTicketDropdown('status')}
                        style={{
                          minHeight: 54,
                          paddingHorizontal: 15,
                          borderRadius: 14,
                          borderWidth: 1,
                          borderColor: theme.border || '#E5DFD5',
                          backgroundColor: theme.background,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 15,
                            lineHeight: 22,
                            fontWeight: '600',
                            color: theme.text,
                            includeFontPadding: true,
                          }}
                        >
                          {getStatusLabel(
                            pendingStatusCode || selectedComplaint.status,
                          )}
                        </Text>
                        <Ionicons
                          name="chevron-down"
                          size={19}
                          color={'#8A8494'}
                        />
                      </TouchableOpacity>

                      <View style={{ marginTop: 13 }}>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '700',
                            color: theme.text,
                            marginBottom: 7,
                          }}
                        >
                          Update remark
                        </Text>
                        <TextInput
                          value={ticketRemark}
                          onChangeText={setTicketRemark}
                          placeholder="Write what was done or what changed..."
                          placeholderTextColor={theme.muted || '#8A8494'}
                          multiline
                          textAlignVertical="top"
                          editable={!savingTicketUpdate}
                          style={{
                            minHeight: 92,
                            maxHeight: 150,
                            paddingHorizontal: 13,
                            paddingVertical: 11,
                            borderRadius: 13,
                            borderWidth: 1,
                            borderColor: theme.border || '#E5DFD5',
                            backgroundColor: theme.background,
                            color: theme.text,
                            fontSize: 13,
                          }}
                        />
                        <TouchableOpacity
                          style={[
                            styles.premiumAssignButton,
                            {
                              marginTop: 10,
                              opacity: savingTicketUpdate ? 0.65 : 1,
                            },
                          ]}
                          activeOpacity={0.85}
                          disabled={savingTicketUpdate}
                          onPress={() =>
                            updateStatus(
                              selectedComplaint._id,
                              pendingStatusCode ||
                                normalizeComplaintStatus(
                                  selectedComplaint.status,
                                ),
                              ticketRemark,
                            )
                          }
                        >
                          {savingTicketUpdate ? (
                            <ActivityIndicator color="#FFFFFF" />
                          ) : (
                            <Text style={styles.premiumAssignButtonText}>
                              Save update
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}

                  {/* ASSIGNMENT */}
                  {canAssign && (
                    <View style={styles.premiumSection}>
                      <View style={styles.premiumSectionHeading}>
                        <View>
                          <Text style={styles.premiumSectionTitle}>
                            {en.tickets.ownership}
                          </Text>
                          <Text style={styles.premiumSectionHint}>
                            {en.tickets.chooseEmployee}
                          </Text>
                        </View>
                        <Ionicons
                          name="person-add-outline"
                          size={20}
                          color={theme.primary}
                        />
                      </View>

                      {loadingEmployees ? (
                        <ActivityIndicator
                          color={theme.primary}
                          style={{ paddingVertical: 16 }}
                        />
                      ) : employees.length > 0 ? (
                        <>
                          <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => setActiveTicketDropdown('employee')}
                            style={{
                              minHeight: 54,
                              paddingHorizontal: 15,
                              borderRadius: 14,
                              borderWidth: 1,
                              borderColor: theme.border || '#E5DFD5',
                              backgroundColor: theme.background,
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                            }}
                          >
                            <View style={{ flex: 1, paddingRight: 12 }}>
                              <Text
                                numberOfLines={1}
                                style={{
                                  fontSize: 14,
                                  lineHeight: 21,
                                  fontWeight: selectedEmployeeId
                                    ? '600'
                                    : '400',
                                  color: selectedEmployeeId
                                    ? theme.text
                                    : '#8A8494',
                                  includeFontPadding: true,
                                }}
                              >
                                {employees.find(
                                  item => item.id === selectedEmployeeId,
                                )
                                  ? `${
                                      employees.find(
                                        item => item.id === selectedEmployeeId,
                                      )?.userName
                                    }${
                                      employees.find(
                                        item => item.id === selectedEmployeeId,
                                      )?.designation
                                        ? ` — ${
                                            employees.find(
                                              item =>
                                                item.id === selectedEmployeeId,
                                            )?.designation
                                          }`
                                        : ''
                                    }`
                                  : en.tickets.selectEmployeePlaceholder}
                              </Text>
                            </View>
                            <Ionicons
                              name="chevron-down"
                              size={19}
                              color={'#8A8494'}
                            />
                          </TouchableOpacity>

                          {/* Hide the action when nothing is selected and the
                              ticket is not assigned ("Remove assignment"
                              would be meaningless). */}
                          {(!!selectedEmployeeId ||
                            !!selectedComplaint.assignedEmployeeId ||
                            !!selectedComplaint.assignedEmployee) && (
                            <TouchableOpacity
                              style={[
                                styles.premiumAssignButton,
                                { opacity: assigningTicket ? 0.65 : 1 },
                              ]}
                              activeOpacity={0.85}
                              disabled={assigningTicket}
                              onPress={assignTicket}
                            >
                              {assigningTicket ? (
                                <ActivityIndicator color="#FFFFFF" />
                              ) : (
                                <Text style={styles.premiumAssignButtonText}>
                                  {!selectedEmployeeId
                                    ? en.tickets.removeAssignment
                                    : selectedComplaint.assignedEmployeeId ||
                                      selectedComplaint.assignedEmployee
                                    ? en.tickets.reassignEmployee
                                    : en.tickets.assignEmployee}
                                </Text>
                              )}
                            </TouchableOpacity>
                          )}
                        </>
                      ) : (
                        <View style={styles.premiumEmpty}>
                          <Text style={styles.premiumSectionHint}>
                            {employeesError || en.tickets.noMappedEmployees}
                          </Text>
                          <TouchableOpacity
                            onPress={() => getEmployees(selectedComplaint._id)}
                            style={{ marginTop: 10 }}
                          >
                            <Text style={styles.premiumRetry}>
                              {en.common.retry}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  )}

                  {/* CURRENT OWNER */}
                  {(isAdmin || isEmployee) && (
                    <View style={styles.premiumSection}>
                      <Text style={styles.premiumSectionTitle}>
                        {en.tickets.assignedTo}
                      </Text>

                      <View style={styles.premiumOwner}>
                        <View style={styles.premiumOwnerIcon}>
                          <Ionicons
                            name="person-outline"
                            size={21}
                            color={theme.primary}
                          />
                        </View>
                        <View style={styles.premiumOwnerCopy}>
                          <Text style={styles.premiumOwnerName}>
                            {selectedComplaint.assignedEmployee?.userName ||
                              en.tickets.notAssigned}
                          </Text>
                          {!!selectedComplaint.assignedEmployee
                            ?.designation && (
                            <Text style={styles.premiumSectionHint}>
                              {selectedComplaint.assignedEmployee.designation}
                            </Text>
                          )}
                          {!!selectedComplaint.assignedEmployee?.email && (
                            <Text style={styles.premiumSectionHint}>
                              {selectedComplaint.assignedEmployee.email}
                            </Text>
                          )}
                        </View>
                      </View>
                    </View>
                  )}
                </>
              )}
            </ScrollView>

            {/* FIXED BOTTOM ACTION */}
            <View style={styles.premiumFooter}>
              <TouchableOpacity
                style={styles.premiumFooterButton}
                activeOpacity={0.85}
                onPress={closeComplaintDetails}
              >
                <Text style={styles.premiumFooterText}>{en.common.done}</Text>
                <Ionicons name="checkmark" size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* CUSTOM TICKET DROPDOWNS: avoids Android native Picker popup clipping */}
      <Modal
        visible={activeTicketDropdown !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setActiveTicketDropdown(null)}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setActiveTicketDropdown(null)}
          style={{
            flex: 1,
            backgroundColor: 'rgba(15, 13, 18, 0.42)',
            justifyContent: 'center',
            paddingHorizontal: 24,
          }}
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => {}}
            style={{
              width: '100%',
              maxHeight: '72%',
              alignSelf: 'center',
              backgroundColor: theme.background,
              borderRadius: 20,
              paddingTop: 19,
              paddingBottom: 10,
              paddingHorizontal: 16,
              borderWidth: 1,
              borderColor: theme.border || '#E7E1D8',
              elevation: 18,
              shadowColor: '#000000',
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.2,
              shadowRadius: 18,
            }}
          >
            <Text
              style={{
                fontSize: 10,
                fontWeight: '800',
                letterSpacing: 1.4,
                color: '#8A8494',
                marginBottom: 5,
              }}
            >
              {activeTicketDropdown === 'status'
                ? en.tickets.workflowEyebrow
                : en.tickets.ownerEyebrow}
            </Text>
            <Text
              style={{
                fontSize: 20,
                lineHeight: 27,
                fontWeight: '800',
                color: theme.text,
                marginBottom: 13,
              }}
            >
              {activeTicketDropdown === 'status'
                ? en.tickets.updateStatus
                : en.tickets.assignEmployee}
            </Text>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {activeTicketDropdown === 'status' ? (
                statuses
                  .map(item => ({
                    label: item.name,
                    value: item.code,
                    icon: getStatusIcon(item.code),
                  }))
                  .map(option => {
                    const selected =
                      normalizeComplaintStatus(selectedComplaint?.status) ===
                      option.value;
                    return (
                      <TouchableOpacity
                        key={option.value}
                        activeOpacity={0.75}
                        onPress={() => {
                          setPendingStatusCode(option.value);
                          setActiveTicketDropdown(null);
                        }}
                        style={{
                          minHeight: 54,
                          flexDirection: 'row',
                          alignItems: 'center',
                          paddingHorizontal: 12,
                          marginBottom: 5,
                          borderRadius: 12,
                          backgroundColor: selected
                            ? theme.primarySoft || '#F1E7D9'
                            : 'transparent',
                        }}
                      >
                        <Ionicons
                          name={option.icon as any}
                          size={20}
                          color={selected ? theme.primary : '#8A8494'}
                        />
                        <Text
                          style={{
                            flex: 1,
                            marginLeft: 12,
                            fontSize: 15,
                            lineHeight: 22,
                            fontWeight: selected ? '700' : '500',
                            color: theme.text,
                            includeFontPadding: true,
                          }}
                        >
                          {option.label}
                        </Text>
                        {selected && (
                          <Ionicons
                            name="checkmark"
                            size={19}
                            color={theme.primary}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })
              ) : (
                <>
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => {
                      setSelectedEmployeeId('');
                      setActiveTicketDropdown(null);
                    }}
                    style={{
                      minHeight: 50,
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingHorizontal: 12,
                      borderRadius: 12,
                      marginBottom: 5,
                    }}
                  >
                    <Ionicons
                      name="person-outline"
                      size={19}
                      color={'#8A8494'}
                    />
                    <Text
                      style={{
                        marginLeft: 12,
                        fontSize: 14,
                        lineHeight: 21,
                        color: theme.text,
                      }}
                    >
                      {en.tickets.unassigned}
                    </Text>
                    {!selectedEmployeeId && (
                      <Ionicons
                        name="checkmark"
                        size={19}
                        color={theme.primary}
                        style={{ marginLeft: 'auto' }}
                      />
                    )}
                  </TouchableOpacity>
                  {employees.map(employee => {
                    const selected = selectedEmployeeId === employee.id;
                    return (
                      <TouchableOpacity
                        key={employee.id}
                        activeOpacity={0.75}
                        onPress={() => {
                          setSelectedEmployeeId(employee.id);
                          setActiveTicketDropdown(null);
                        }}
                        style={{
                          minHeight: 58,
                          flexDirection: 'row',
                          alignItems: 'center',
                          paddingHorizontal: 12,
                          marginBottom: 5,
                          borderRadius: 12,
                          backgroundColor: selected
                            ? theme.primarySoft || '#F1E7D9'
                            : 'transparent',
                        }}
                      >
                        <View
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 12,
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: selected
                              ? theme.background
                              : theme.background || '#F7F5F1',
                            borderWidth: 1,
                            borderColor: theme.border || '#E7E1D8',
                          }}
                        >
                          <Ionicons
                            name="person-outline"
                            size={18}
                            color={theme.primary}
                          />
                        </View>
                        <View style={{ flex: 1, marginLeft: 11 }}>
                          <Text
                            numberOfLines={1}
                            style={{
                              fontSize: 14,
                              lineHeight: 20,
                              fontWeight: selected ? '700' : '600',
                              color: theme.text,
                            }}
                          >
                            {employee.userName}
                          </Text>
                          {!!employee.designation && (
                            <Text
                              numberOfLines={1}
                              style={{
                                fontSize: 11,
                                lineHeight: 16,
                                marginTop: 2,
                                color: '#8A8494',
                              }}
                            >
                              {employee.designation}
                            </Text>
                          )}
                        </View>
                        {selected && (
                          <Ionicons
                            name="checkmark-circle"
                            size={20}
                            color={theme.primary}
                          />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </>
              )}
            </ScrollView>

            <TouchableOpacity
              onPress={() => setActiveTicketDropdown(null)}
              style={{
                height: 45,
                marginTop: 8,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: theme.background,
                borderWidth: 1,
                borderColor: theme.border || '#E7E1D8',
              }}
            >
              <Text
                style={{ fontSize: 13, fontWeight: '700', color: theme.text }}
              >
                {en.common.cancel}
              </Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* 
          ATTACHMENTS MODAL
       */}

      <Modal
        visible={attachmentModalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeAttachments}
      >
        <View style={styles.attachmentsModalOverlay}>
          <View style={styles.attachmentsModalContainer}>
            <View style={styles.attachmentsModalHeader}>
              <View>
                <Text style={styles.attachmentsModalTitle}>
                  {en.tickets.attachments}
                </Text>

                <Text style={styles.attachmentsModalSubtitle}>
                  {attachmentImages.length}{' '}
                  {attachmentImages.length === 1
                    ? en.common.image
                    : en.common.images}
                </Text>
              </View>

              <TouchableOpacity
                style={styles.modalCloseButton}
                onPress={closeAttachments}
              >
                <Text style={styles.modalCloseText}>×</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.attachmentGrid}
              showsVerticalScrollIndicator={false}
            >
              {attachmentImages.map((imageUrl, index) => (
                <TouchableOpacity
                  key={index}
                  style={styles.attachmentImageWrapper}
                  activeOpacity={0.85}
                  onPress={() => openImage(imageUrl)}
                >
                  <Image
                    source={{
                      uri: imageUrl,
                    }}
                    style={styles.attachmentGridImage}
                    resizeMode="cover"
                  />

                  <View style={styles.attachmentImageNumber}>
                    <Text style={styles.attachmentImageNumberText}>
                      {index + 1}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* 
          FULL IMAGE
       */}

      <Modal
        visible={selectedImage !== null}
        transparent
        animationType="fade"
        onRequestClose={closeImage}
      >
        <View style={styles.imageModal}>
          <TouchableOpacity style={styles.closeButton} onPress={closeImage}>
            <Text style={styles.closeButtonText}>×</Text>
          </TouchableOpacity>

          {selectedImage && (
            <Image
              source={{
                uri: selectedImage,
              }}
              style={styles.fullScreenImage}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>
    </>
  );
};

export default ComplainPage;

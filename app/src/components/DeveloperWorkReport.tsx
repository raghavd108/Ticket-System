import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from 'react-native-vector-icons/Ionicons';
import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Config from 'react-native-config';
import { useTheme } from '../context/ThemeContext';

const API_URL = Config.API_URL;

interface Developer {
  id: string;
  _id?: string;
  userName?: string;
  name?: string;
  email?: string;
  designation?: string;
}

interface ReportActivity {
  id: string;
  _id?: string;
  complaintId?: string;
  remark: string;
  previousStatus?: string | null;
  newStatus?: string | null;
  createdAt: string;
  complaint?: {
    id?: string;
    _id?: string;
    module?: string;
    problem?: string;
    status?: {
      code?: string;
      name?: string;
    } | null;
  } | null;
}

interface WorkReport {
  developer?: Developer;
  filters?: {
    from: string;
    to: string;
  };
  summary?: {
    totalUpdates: number;
    totalTickets: number;
  };
  activities?: ReportActivity[];
}

type CalendarTarget = 'from' | 'to';

const dateString = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

const displayDate = (value: string): string => {
  if (!value) return '';

  const [year, month, day] = value.split('-');

  if (!year || !month || !day) return value;

  return `${day}-${month}-${year}`;
};

const parseDate = (value: string): Date => {
  const [year, month, day] = value.split('-').map(Number);

  return new Date(year, month - 1, day);
};

const formatActivityDate = (value: string): string => {
  if (!value) return '';

  return new Date(value).toLocaleString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const DeveloperWorkReport: React.FC = () => {
  const { theme } = useTheme();

  const today = useMemo(() => dateString(new Date()), []);

  const [developers, setDevelopers] = useState<Developer[]>([]);
  const [selectedDeveloper, setSelectedDeveloper] = useState<Developer | null>(
    null,
  );

  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);

  const [loadingDevelopers, setLoadingDevelopers] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [report, setReport] = useState<WorkReport | null>(null);

  const [developerPickerVisible, setDeveloperPickerVisible] = useState(false);
  const [calendarVisible, setCalendarVisible] = useState(false);

  const [calendarTarget, setCalendarTarget] = useState<CalendarTarget>('from');
  const [calendarMonth, setCalendarMonth] = useState(new Date());

  const colors = {
    background: theme.background,
    card: theme.white,
    text: theme.text,
    muted: theme.muted,
    border: theme.border,
    primary: theme.primary,
    primarySoft: theme.primarySoft || theme.background,
  };

  // =====================================================
  // FETCH DEVELOPERS
  // =====================================================

  const fetchDevelopers = async () => {
    try {
      setLoadingDevelopers(true);

      const token = await AsyncStorage.getItem('token');

      if (!token) {
        throw new Error('Authentication token not found');
      }

      const response = await axios.get(
        `${API_URL}/api/complain/reports/developers`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      const list = response.data?.developers || [];

      setDevelopers(Array.isArray(list) ? list : []);
    } catch (error: any) {
      console.log(
        'FETCH REPORT DEVELOPERS ERROR:',
        error?.response?.data || error,
      );

      Alert.alert(
        'Unable to load developers',
        error?.response?.data?.message || error?.message || 'Please try again.',
      );
    } finally {
      setLoadingDevelopers(false);
    }
  };

  useEffect(() => {
    fetchDevelopers();
  }, []);

  // =====================================================
  // GENERATE REPORT
  // =====================================================

  const generateReport = async () => {
    if (!selectedDeveloper) {
      Alert.alert('Select developer', 'Please select a developer first.');
      return;
    }

    if (from > to) {
      Alert.alert('Invalid date range', 'Start date cannot be after end date.');
      return;
    }

    try {
      setGenerating(true);
      setReport(null);

      const token = await AsyncStorage.getItem('token');

      if (!token) {
        throw new Error('Authentication token not found');
      }

      const employeeId = selectedDeveloper.id || selectedDeveloper._id;

      const response = await axios.get(
        `${API_URL}/api/complain/reports/developer-work`,
        {
          params: {
            employeeId,
            from,
            to,
          },
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      setReport(response.data);
    } catch (error: any) {
      console.log(
        'GENERATE DEVELOPER REPORT ERROR:',
        error?.response?.data || error,
      );

      Alert.alert(
        'Unable to generate report',
        error?.response?.data?.message || error?.message || 'Please try again.',
      );
    } finally {
      setGenerating(false);
    }
  };

  // =====================================================
  // CALENDAR
  // =====================================================

  const openCalendar = (target: CalendarTarget) => {
    setCalendarTarget(target);

    const selectedDate = target === 'from' ? from : to;

    setCalendarMonth(parseDate(selectedDate));
    setCalendarVisible(true);
  };

  const changeCalendarMonth = (direction: number) => {
    setCalendarMonth(
      previous =>
        new Date(previous.getFullYear(), previous.getMonth() + direction, 1),
    );
  };

  const selectCalendarDate = (day: number) => {
    const selectedDate = new Date(
      calendarMonth.getFullYear(),
      calendarMonth.getMonth(),
      day,
    );

    const formattedDate = dateString(selectedDate);

    if (calendarTarget === 'from') {
      setFrom(formattedDate);
    } else {
      setTo(formattedDate);
    }

    setReport(null);
    setCalendarVisible(false);
  };

  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();

    const firstDay = new Date(year, month, 1).getDay();
    const totalDays = new Date(year, month + 1, 0).getDate();

    const days: Array<number | null> = [];

    for (let i = 0; i < firstDay; i++) {
      days.push(null);
    }

    for (let day = 1; day <= totalDays; day++) {
      days.push(day);
    }

    return days;
  }, [calendarMonth]);

  const selectedCalendarDate = calendarTarget === 'from' ? from : to;

  // =====================================================
  // REUSABLE DATE FIELD
  // =====================================================

  const renderDateField = (
    label: string,
    value: string,
    target: CalendarTarget,
  ) => (
    <View style={componentStyles.dateColumn}>
      <Text style={[componentStyles.label, { color: colors.text }]}>
        {label}
      </Text>

      <TouchableOpacity
        activeOpacity={0.75}
        onPress={() => openCalendar(target)}
        style={[
          componentStyles.input,
          componentStyles.dateInput,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
          },
        ]}
      >
        <Text style={[componentStyles.dateText, { color: colors.text }]}>
          {displayDate(value)}
        </Text>

        <Ionicons name="calendar-outline" size={19} color={colors.primary} />
      </TouchableOpacity>
    </View>
  );

  // =====================================================
  // MAIN UI
  // =====================================================

  return (
    <View
      style={[
        componentStyles.container,
        { backgroundColor: colors.background },
      ]}
    >
      <ScrollView
        style={componentStyles.mainScroll}
        contentContainerStyle={componentStyles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* REPORT HEADER */}

        <View style={componentStyles.header}>
          <View style={componentStyles.headerIcon}>
            <Ionicons
              name="document-text-outline"
              size={22}
              color={colors.primary}
            />
          </View>

          <View style={{ flex: 1 }}>
            <Text style={[componentStyles.heading, { color: colors.text }]}>
              Developer Work Report
            </Text>

            <Text
              style={[componentStyles.description, { color: colors.muted }]}
            >
              Generate reports from work remarks recorded in ticket updates.
            </Text>
          </View>
        </View>

        {/* DEVELOPER SELECTOR */}

        <Text style={[componentStyles.label, { color: colors.text }]}>
          Select Developer
        </Text>

        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setDeveloperPickerVisible(true)}
          style={[
            componentStyles.input,
            componentStyles.selector,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
            },
          ]}
        >
          <Text
            numberOfLines={1}
            style={{
              color: selectedDeveloper ? colors.text : colors.muted,
              fontSize: 13,
              flex: 1,
            }}
          >
            {selectedDeveloper
              ? selectedDeveloper.userName ||
                selectedDeveloper.name ||
                selectedDeveloper.email
              : 'Choose a developer'}
          </Text>

          <Ionicons name="chevron-down" size={19} color={colors.muted} />
        </TouchableOpacity>

        {/* DATE SELECTORS */}

        <View style={componentStyles.dateRow}>
          {renderDateField('From Date', from, 'from')}
          {renderDateField('To Date', to, 'to')}
        </View>

        <Text style={[componentStyles.helperText, { color: colors.muted }]}>
          Date format: DD-MM-YYYY
        </Text>

        {/* GENERATE BUTTON */}

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={generateReport}
          disabled={generating || loadingDevelopers}
          style={[
            componentStyles.generateButton,
            {
              backgroundColor: colors.primary,
              opacity: generating ? 0.7 : 1,
            },
          ]}
        >
          {generating ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Ionicons
                name="document-text-outline"
                size={19}
                color="#FFFFFF"
              />

              <Text style={componentStyles.generateButtonText}>
                Generate Report
              </Text>
            </>
          )}
        </TouchableOpacity>

        {/* LOADING */}

        {loadingDevelopers && (
          <View style={componentStyles.loadingContainer}>
            <ActivityIndicator color={colors.primary} />

            <Text style={{ color: colors.muted, marginTop: 8, fontSize: 12 }}>
              Loading developers...
            </Text>
          </View>
        )}

        {/* NO DEVELOPERS */}

        {!loadingDevelopers && developers.length === 0 && (
          <View
            style={[
              componentStyles.emptyNotice,
              { backgroundColor: colors.primarySoft },
            ]}
          >
            <Text style={{ color: colors.text, fontSize: 12 }}>
              No active employees with a Developer designation were found.
            </Text>
          </View>
        )}

        {/* REPORT RESULT */}

        {report && (
          <View style={componentStyles.reportContainer}>
            <View style={componentStyles.reportTitleRow}>
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    componentStyles.reportHeading,
                    { color: colors.text },
                  ]}
                >
                  Work Report
                </Text>

                <Text
                  style={[
                    componentStyles.reportSubheading,
                    { color: colors.muted },
                  ]}
                >
                  {report.developer?.userName ||
                    report.developer?.name ||
                    'Developer'}
                </Text>

                <Text
                  style={[
                    componentStyles.reportSubheading,
                    { color: colors.muted },
                  ]}
                >
                  {displayDate(report.filters?.from || from)} to{' '}
                  {displayDate(report.filters?.to || to)}
                </Text>
              </View>

              <View
                style={[
                  componentStyles.reportIcon,
                  { backgroundColor: colors.primarySoft },
                ]}
              >
                <Ionicons
                  name="analytics-outline"
                  size={23}
                  color={colors.primary}
                />
              </View>
            </View>

            {/* SUMMARY */}

            <View style={componentStyles.summaryRow}>
              <View
                style={[
                  componentStyles.summaryCard,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Ionicons
                  name="chatbubble-ellipses-outline"
                  size={21}
                  color={colors.primary}
                />

                <Text
                  style={[componentStyles.summaryValue, { color: colors.text }]}
                >
                  {report.summary?.totalUpdates ?? 0}
                </Text>

                <Text
                  style={[
                    componentStyles.summaryLabel,
                    { color: colors.muted },
                  ]}
                >
                  Work Updates
                </Text>
              </View>

              <View
                style={[
                  componentStyles.summaryCard,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Ionicons
                  name="ticket-outline"
                  size={21}
                  color={colors.primary}
                />

                <Text
                  style={[componentStyles.summaryValue, { color: colors.text }]}
                >
                  {report.summary?.totalTickets ?? 0}
                </Text>

                <Text
                  style={[
                    componentStyles.summaryLabel,
                    { color: colors.muted },
                  ]}
                >
                  Tickets Worked On
                </Text>
              </View>
            </View>

            {/* ACTIVITY LIST */}

            <Text
              style={[componentStyles.sectionHeading, { color: colors.text }]}
            >
              Recorded Work
            </Text>

            {report.activities && report.activities.length > 0 ? (
              report.activities.map((activity, index) => {
                const ticket = activity.complaint;

                return (
                  <View
                    key={activity.id || activity._id || String(index)}
                    style={[
                      componentStyles.activityCard,
                      {
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    <View style={componentStyles.activityHeader}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text
                          style={[
                            componentStyles.ticketModule,
                            { color: colors.text },
                          ]}
                        >
                          {ticket?.module || 'Ticket'}
                        </Text>

                        <Text
                          style={[
                            componentStyles.ticketId,
                            { color: colors.muted },
                          ]}
                        >
                          Ticket ID:{' '}
                          {ticket?.id ||
                            ticket?._id ||
                            activity.complaintId ||
                            'Unavailable'}
                        </Text>
                      </View>

                      {!!ticket?.status?.name && (
                        <View
                          style={[
                            componentStyles.statusBadge,
                            { backgroundColor: colors.primarySoft },
                          ]}
                        >
                          <Text
                            style={[
                              componentStyles.statusText,
                              { color: colors.primary },
                            ]}
                          >
                            {ticket.status.name}
                          </Text>
                        </View>
                      )}
                    </View>

                    {!!ticket?.problem && (
                      <Text
                        numberOfLines={3}
                        style={[
                          componentStyles.ticketProblem,
                          { color: colors.muted },
                        ]}
                      >
                        {ticket.problem}
                      </Text>
                    )}

                    <View
                      style={[
                        componentStyles.remarkContainer,
                        { borderLeftColor: colors.primary },
                      ]}
                    >
                      <Text
                        style={[
                          componentStyles.remarkText,
                          { color: colors.text },
                        ]}
                      >
                        {activity.remark}
                      </Text>
                    </View>

                    {!!activity.newStatus && (
                      <Text
                        style={[
                          componentStyles.statusUpdate,
                          { color: colors.muted },
                        ]}
                      >
                        Status updated: {activity.previousStatus || 'New'} →{' '}
                        {activity.newStatus}
                      </Text>
                    )}

                    <View style={componentStyles.activityFooter}>
                      <Ionicons
                        name="time-outline"
                        size={14}
                        color={colors.muted}
                      />

                      <Text
                        style={[
                          componentStyles.activityDate,
                          { color: colors.muted },
                        ]}
                      >
                        {formatActivityDate(activity.createdAt)}
                      </Text>
                    </View>
                  </View>
                );
              })
            ) : (
              <View
                style={[
                  componentStyles.noActivity,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                  },
                ]}
              >
                <Ionicons
                  name="document-text-outline"
                  size={32}
                  color={colors.muted}
                />

                <Text
                  style={[
                    componentStyles.noActivityTitle,
                    { color: colors.text },
                  ]}
                >
                  No Work Remarks Found
                </Text>

                <Text
                  style={[
                    componentStyles.noActivityDescription,
                    { color: colors.muted },
                  ]}
                >
                  This developer has no ticket remarks in the selected date
                  range.
                </Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* =====================================================
          DEVELOPER SELECTION MODAL
      ===================================================== */}

      <Modal
        visible={developerPickerVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setDeveloperPickerVisible(false)}
      >
        <View style={componentStyles.modalOverlay}>
          <View
            style={[
              componentStyles.modalContent,
              { backgroundColor: colors.background },
            ]}
          >
            <View style={componentStyles.modalHeader}>
              <Text
                style={[componentStyles.modalTitle, { color: colors.text }]}
              >
                Select Developer
              </Text>

              <TouchableOpacity
                onPress={() => setDeveloperPickerVisible(false)}
                style={componentStyles.closeButton}
              >
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {developers.map(developer => {
                const isSelected =
                  (selectedDeveloper?.id || selectedDeveloper?._id) ===
                  (developer.id || developer._id);

                return (
                  <TouchableOpacity
                    key={developer.id || developer._id}
                    activeOpacity={0.7}
                    onPress={() => {
                      setSelectedDeveloper(developer);
                      setReport(null);
                      setDeveloperPickerVisible(false);
                    }}
                    style={[
                      componentStyles.developerItem,
                      { borderBottomColor: colors.border },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          componentStyles.developerName,
                          { color: colors.text },
                        ]}
                      >
                        {developer.userName ||
                          developer.name ||
                          developer.email ||
                          'Developer'}
                      </Text>

                      <Text
                        style={[
                          componentStyles.developerEmail,
                          { color: colors.muted },
                        ]}
                      >
                        {developer.designation || 'Developer'}
                        {developer.email ? ` · ${developer.email}` : ''}
                      </Text>
                    </View>

                    {isSelected && (
                      <Ionicons
                        name="checkmark-circle"
                        size={21}
                        color={colors.primary}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* =====================================================
          CALENDAR MODAL
      ===================================================== */}

      <Modal
        visible={calendarVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setCalendarVisible(false)}
      >
        <View style={componentStyles.modalOverlay}>
          <View
            style={[
              componentStyles.calendarModal,
              { backgroundColor: colors.card },
            ]}
          >
            <View style={componentStyles.modalHeader}>
              <Text
                style={[componentStyles.modalTitle, { color: colors.text }]}
              >
                Select {calendarTarget === 'from' ? 'From' : 'To'} Date
              </Text>

              <TouchableOpacity
                onPress={() => setCalendarVisible(false)}
                style={componentStyles.closeButton}
              >
                <Ionicons name="close" size={22} color={colors.text} />
              </TouchableOpacity>
            </View>

            {/* MONTH NAVIGATION */}

            <View style={componentStyles.monthHeader}>
              <TouchableOpacity
                onPress={() => changeCalendarMonth(-1)}
                style={componentStyles.monthArrow}
              >
                <Ionicons name="chevron-back" size={21} color={colors.text} />
              </TouchableOpacity>

              <Text
                style={[componentStyles.monthTitle, { color: colors.text }]}
              >
                {calendarMonth.toLocaleDateString('en-IN', {
                  month: 'long',
                  year: 'numeric',
                })}
              </Text>

              <TouchableOpacity
                onPress={() => changeCalendarMonth(1)}
                style={componentStyles.monthArrow}
              >
                <Ionicons
                  name="chevron-forward"
                  size={21}
                  color={colors.text}
                />
              </TouchableOpacity>
            </View>

            {/* WEEK DAYS */}

            <View style={componentStyles.calendarGrid}>
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
                <View key={day} style={componentStyles.calendarCell}>
                  <Text
                    style={[componentStyles.weekDay, { color: colors.muted }]}
                  >
                    {day}
                  </Text>
                </View>
              ))}
            </View>

            {/* CALENDAR DAYS */}

            <View style={componentStyles.calendarGrid}>
              {calendarDays.map((day, index) => {
                if (day === null) {
                  return (
                    <View
                      key={`empty-${index}`}
                      style={componentStyles.calendarCell}
                    />
                  );
                }

                const selectedDate = dateString(
                  new Date(
                    calendarMonth.getFullYear(),
                    calendarMonth.getMonth(),
                    day,
                  ),
                );

                const isSelected = selectedDate === selectedCalendarDate;
                const isToday = selectedDate === today;

                return (
                  <TouchableOpacity
                    key={selectedDate}
                    activeOpacity={0.7}
                    onPress={() => selectCalendarDate(day)}
                    style={[
                      componentStyles.calendarCell,
                      componentStyles.dayCell,
                      isSelected && { backgroundColor: colors.primary },
                      !isSelected &&
                        isToday && {
                          borderWidth: 1,
                          borderColor: colors.primary,
                        },
                    ]}
                  >
                    <Text
                      style={[
                        componentStyles.dayText,
                        {
                          color: isSelected ? '#FFFFFF' : colors.text,
                        },
                      ]}
                    >
                      {day}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={componentStyles.calendarFooter}>
              <Text
                style={[
                  componentStyles.selectedDateText,
                  { color: colors.muted },
                ]}
              >
                Selected: {displayDate(selectedCalendarDate)}
              </Text>

              <TouchableOpacity
                onPress={() => setCalendarVisible(false)}
                style={[
                  componentStyles.calendarDoneButton,
                  { backgroundColor: colors.primary },
                ]}
              >
                <Text style={componentStyles.calendarDoneText}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

// =====================================================
// STYLES
// =====================================================

const componentStyles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 0,
  },

  mainScroll: {
    flex: 1,
  },

  // Extra top padding prevents the component heading
  // from sitting directly against the parent modal header.
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 40,
    flexGrow: 1,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
    paddingTop: 4,
  },

  headerIcon: {
    width: 43,
    height: 43,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(35, 91, 180, 0.10)',
    marginRight: 12,
  },

  heading: {
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 25,
  },

  description: {
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },

  label: {
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
  },

  input: {
    minHeight: 51,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 14,
  },

  selector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },

  dateRow: {
    flexDirection: 'row',
    marginHorizontal: -5,
  },

  dateColumn: {
    flex: 1,
    paddingHorizontal: 5,
  },

  dateInput: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  dateText: {
    fontSize: 13,
    fontWeight: '700',
  },

  helperText: {
    fontSize: 10,
    marginTop: 8,
  },

  generateButton: {
    minHeight: 52,
    borderRadius: 13,
    marginTop: 21,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },

  generateButtonText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13,
    marginLeft: 9,
  },

  loadingContainer: {
    alignItems: 'center',
    padding: 22,
  },

  emptyNotice: {
    padding: 14,
    borderRadius: 12,
    marginTop: 14,
  },

  reportContainer: {
    marginTop: 30,
  },

  reportTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 18,
  },

  reportHeading: {
    fontSize: 19,
    fontWeight: '800',
    lineHeight: 26,
  },

  reportSubheading: {
    fontSize: 11,
    lineHeight: 18,
    marginTop: 3,
  },

  reportIcon: {
    width: 43,
    height: 43,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },

  summaryRow: {
    flexDirection: 'row',
    marginHorizontal: -5,
    marginBottom: 25,
  },

  summaryCard: {
    flex: 1,
    marginHorizontal: 5,
    padding: 14,
    minHeight: 125,
    borderRadius: 15,
    borderWidth: 1,
  },

  summaryValue: {
    fontSize: 24,
    fontWeight: '800',
    marginTop: 9,
  },

  summaryLabel: {
    fontSize: 10,
    marginTop: 4,
  },

  sectionHeading: {
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 12,
  },

  activityCard: {
    borderWidth: 1,
    borderRadius: 15,
    padding: 15,
    marginBottom: 12,
  },

  activityHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },

  ticketModule: {
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 19,
  },

  ticketId: {
    fontSize: 10,
    lineHeight: 16,
    marginTop: 4,
  },

  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 9,
    maxWidth: 120,
  },

  statusText: {
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
  },

  ticketProblem: {
    fontSize: 11,
    lineHeight: 18,
    marginTop: 10,
  },

  remarkContainer: {
    borderLeftWidth: 3,
    paddingLeft: 11,
    marginTop: 13,
    paddingVertical: 2,
  },

  remarkText: {
    fontSize: 13,
    lineHeight: 21,
  },

  statusUpdate: {
    fontSize: 10,
    lineHeight: 16,
    marginTop: 10,
  },

  activityFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 13,
  },

  activityDate: {
    fontSize: 10,
    marginLeft: 6,
  },

  noActivity: {
    alignItems: 'center',
    padding: 25,
    borderWidth: 1,
    borderRadius: 14,
  },

  noActivityTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: 10,
  },

  noActivityDescription: {
    fontSize: 11,
    textAlign: 'center',
    lineHeight: 17,
    marginTop: 6,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 22,
  },

  modalContent: {
    width: '100%',
    maxHeight: '75%',
    borderRadius: 18,
    padding: 17,
  },

  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },

  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
  },

  closeButton: {
    width: 35,
    height: 35,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },

  developerItem: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  developerName: {
    fontSize: 13,
    fontWeight: '700',
  },

  developerEmail: {
    fontSize: 10,
    marginTop: 4,
  },

  calendarModal: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 18,
    padding: 17,
  },

  monthHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },

  monthArrow: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },

  monthTitle: {
    fontSize: 15,
    fontWeight: '800',
  },

  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },

  calendarCell: {
    width: '14.2857%',
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },

  weekDay: {
    fontSize: 10,
    fontWeight: '700',
  },

  dayCell: {
    borderRadius: 21,
  },

  dayText: {
    fontSize: 12,
    fontWeight: '600',
  },

  calendarFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 16,
  },

  selectedDateText: {
    fontSize: 11,
    fontWeight: '600',
  },

  calendarDoneButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 9,
  },

  calendarDoneText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
});

export default DeveloperWorkReport;

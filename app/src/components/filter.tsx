import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Pressable,
  ScrollView,
  StyleSheet,
  Platform,
} from 'react-native';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import Ionicons from 'react-native-vector-icons/Ionicons';
import { useTheme } from '../context/ThemeContext';
import {
  DEFAULT_TICKET_STATUSES,
  TicketStatus,
  getStatusColor,
} from '../hooks/useTicketStatuses';
import { DateFilter } from '../hooks/useFilter';

type Organisation = {
  _id: string;
  name: string;
  orgType: string;
};

type Option = {
  label: string;
  value: string;
};

type FilterProps = {
  role?: string;
  clientorganisation?: string;
  organisations?: Organisation[];

  softwareFilter: string;
  setSoftwareFilter: (value: string) => void;

  organisationFilter: string;
  setorganisationFilter: (value: string) => void;

  orgTypeFilter: string;
  setOrgTypeFilter: (value: string) => void;

  statusFilter: string;
  setStatusFilter: (value: string) => void;

  sortFilter: string;
  setSortFilter: (value: string) => void;

  statuses?: TicketStatus[];
  modules?: string[];

  dateFilter: DateFilter;
  setDateFilter: (value: DateFilter) => void;
  customFrom: Date | null;
  setCustomFrom: (value: Date | null) => void;
  customTo: Date | null;
  setCustomTo: (value: Date | null) => void;

  onApply?: () => void;
  onClose?: () => void;
};

type Styles = ReturnType<typeof createStyles>;

/* -------------------------------------------------------
   INLINE DROPDOWN
   Opens below its own field. No Modal or native Picker.
------------------------------------------------------- */

const FilterDropdown = ({
  id,
  label,
  value,
  options,
  onChange,
  styles,
  theme,
  open,
  onToggle,
  onClose,
}: {
  id: string;
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  styles: Styles;
  theme: ReturnType<typeof useTheme>['theme'];
  open: boolean;
  onToggle: (id: string) => void;
  onClose: () => void;
}) => {
  const selected = options.find(item => item.value === value);

  return (
    <View style={[styles.field, open && styles.fieldOpen]}>
      <Text style={styles.label}>{label}</Text>

      <TouchableOpacity
        style={[styles.dropdown, open && styles.dropdownOpen]}
        onPress={() => onToggle(id)}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label || ''}`}
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.dropdownValue} numberOfLines={1}>
          {selected?.label || 'Select an option'}
        </Text>

        <View style={[styles.dropdownIcon, open && styles.dropdownIconOpen]}>
          <Ionicons
            name={open ? 'chevron-up' : 'chevron-down'}
            size={17}
            color={theme.primaryDark}
          />
        </View>
      </TouchableOpacity>

      {open && (
        <View style={styles.inlineOptions}>
          <View style={styles.optionsCaption}>
            <Text style={styles.optionsCaptionText}>
              SELECT {label.toUpperCase()}
            </Text>

            <Text style={styles.optionsCount}>{options.length} options</Text>
          </View>

          <View style={styles.optionsContent}>
            {options.map((item, index) => {
              const selectedOption = item.value === value;

              return (
                <Pressable
                  key={`${item.value}-${index}`}
                  style={({ pressed }) => [
                    styles.inlineOption,
                    selectedOption && styles.inlineOptionSelected,
                    pressed && styles.optionPressed,
                  ]}
                  onPress={() => {
                    onChange(item.value);
                    onClose();
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{
                    selected: selectedOption,
                  }}
                >
                  <View
                    style={[
                      styles.optionMarker,
                      selectedOption && styles.optionMarkerSelected,
                    ]}
                  >
                    {selectedOption && (
                      <Ionicons
                        name="checkmark"
                        size={13}
                        color={theme.everWhite}
                      />
                    )}
                  </View>

                  <Text
                    style={[
                      styles.inlineOptionText,
                      selectedOption && styles.inlineOptionTextSelected,
                    ]}
                    numberOfLines={2}
                  >
                    {item.label}
                  </Text>

                  {selectedOption && (
                    <View style={styles.selectedLabel}>
                      <Text style={styles.selectedLabelText}>SELECTED</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
};

/* -------------------------------------------------------
   CHIP SELECTOR
------------------------------------------------------- */

const ChoiceChips = ({
  label,
  value,
  options,
  onChange,
  styles,
  theme,
  status = false,
}: {
  label: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  styles: Styles;
  theme: ReturnType<typeof useTheme>['theme'];
  status?: boolean;
}) => {
  const statusColor = (item: string) =>
    item === 'all' ? theme.primary : getStatusColor(item);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>

      <View style={styles.chipsContainer}>
        {options.map(option => {
          const selected = value === option.value;
          const color = status ? statusColor(option.value) : theme.primary;

          return (
            <TouchableOpacity
              key={option.value}
              style={[
                styles.chip,
                selected && !status && styles.chipSelected,
                selected &&
                  status && {
                    backgroundColor: color + '20',
                    borderColor: color,
                  },
              ]}
              onPress={() => onChange(option.value)}
              activeOpacity={0.75}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              {status && option.value !== 'all' && (
                <View style={[styles.statusDot, { backgroundColor: color }]} />
              )}

              {selected && !status && (
                <Ionicons
                  name="checkmark"
                  size={14}
                  color={theme.everWhite}
                  style={styles.chipCheck}
                />
              )}

              <Text
                style={[
                  styles.chipText,
                  selected && !status && styles.chipTextSelected,
                  selected &&
                    status && {
                      color,
                      fontWeight: '800',
                    },
                ]}
              >
                {option.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

/* -------------------------------------------------------
   MAIN FILTER PANEL
------------------------------------------------------- */

const Filter = ({
  role,
  clientorganisation,
  organisations = [],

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

  statuses = DEFAULT_TICKET_STATUSES,
  modules = [],

  dateFilter,
  setDateFilter,
  customFrom,
  setCustomFrom,
  customTo,
  setCustomTo,

  onApply,
  onClose,
}: FilterProps) => {
  const { theme } = useTheme();
  const styles = createStyles(theme);

  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [activeDatePicker, setActiveDatePicker] = useState<
    'from' | 'to' | null
  >(null);

  const isClient = role?.toLowerCase() === 'client';
  const isAdmin = role?.toLowerCase() === 'admin';
  const isEmployee = role?.toLowerCase() === 'employee';

  const toggleDropdown = (id: string) => {
    setOpenDropdown(current => (current === id ? null : id));
  };

  const filteredOrganisations = useMemo(
    () =>
      orgTypeFilter === 'all'
        ? organisations
        : organisations.filter(item => item.orgType === orgTypeFilter),
    [organisations, orgTypeFilter],
  );

  useEffect(() => {
    if (
      organisationFilter !== 'all' &&
      orgTypeFilter !== 'all' &&
      !filteredOrganisations.some(item => item.name === organisationFilter)
    ) {
      setorganisationFilter('all');
    }
  }, [
    organisationFilter,
    orgTypeFilter,
    filteredOrganisations,
    setorganisationFilter,
  ]);

  // Modules are free text on the ticket form, so offer the ones in use.
  const softwareOptions: Option[] = [
    { label: 'All Software', value: 'all' },
    ...modules.map(item => ({ label: item, value: item })),
  ];

  // Organisation types are stored as entered when the organisation was
  // created, so offer the types actually in use (exact values) instead of a
  // fixed list that may never match.
  const organisationTypeOptions: Option[] = [
    { label: 'All types', value: 'all' },
    ...Array.from(
      new Set(
        organisations
          .map(item => (item.orgType || '').trim())
          .filter(type => type.length > 0),
      ),
    )
      .sort((a, b) => a.localeCompare(b))
      .map(type => ({ label: type, value: type })),
  ];

  const statusOptions: Option[] = [
    { label: 'All Status', value: 'all' },
    ...statuses.map(item => ({ label: item.name, value: item.code })),
  ];

  const dateOptions: Option[] = [
    { label: 'All time', value: 'all' },
    { label: 'Today', value: 'today' },
    { label: 'Last 7 days', value: '7d' },
    { label: 'Last 30 days', value: '30d' },
    { label: 'This month', value: 'month' },
    { label: 'Custom', value: 'custom' },
  ];

  const formatPickerDate = (date: Date | null) =>
    date
      ? date.toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : 'Select date';

  const handleDateChange = (event: DateTimePickerEvent, selected?: Date) => {
    const target = activeDatePicker;

    if (Platform.OS === 'android') {
      setActiveDatePicker(null);
    }

    if (event.type === 'dismissed' || !selected || !target) {
      return;
    }

    if (target === 'from') {
      setCustomFrom(selected);
      if (customTo && customTo.getTime() < selected.getTime()) {
        setCustomTo(null);
      }
    } else {
      setCustomTo(selected);
    }
  };

  const sortOptions: Option[] = [
    { label: 'Newest first', value: 'newest' },
    { label: 'Oldest first', value: 'oldest' },
  ];

  const activeCount = [
    softwareFilter !== 'all',
    !isClient && organisationFilter !== 'all',
    (isAdmin || isEmployee) && orgTypeFilter !== 'all',
    statusFilter !== 'all',
    dateFilter !== 'all',
    sortFilter !== 'newest',
  ].filter(Boolean).length;

  const resetFilters = () => {
    setSoftwareFilter('all');
    setorganisationFilter('all');
    setOrgTypeFilter('all');
    setStatusFilter('all');
    setSortFilter('newest');
    setDateFilter('all');
    setCustomFrom(null);
    setCustomTo(null);
    setActiveDatePicker(null);
    setOpenDropdown(null);
  };

  return (
    <View style={styles.container}>
      {/* HEADER */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View style={styles.heading}>
            <View style={styles.eyebrowRow}>
              <View style={styles.accentMark} />
              <Text style={styles.eyebrow}>TICKET MANAGEMENT</Text>
            </View>

            <Text style={styles.title}>Filter tickets</Text>

            <Text style={styles.subtitle}>Find exactly what you need.</Text>
          </View>

          <TouchableOpacity
            style={styles.closeButton}
            onPress={onClose}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Close filters"
          >
            <Ionicons name="close" size={23} color={theme.ink} />
          </TouchableOpacity>
        </View>

        <View style={styles.headerMeta}>
          <View style={styles.metaIcon}>
            <Ionicons name="options-outline" size={15} color={theme.primary} />
          </View>

          <Text style={styles.metaText}>
            {activeCount === 0
              ? 'All tickets'
              : `${activeCount} filter${activeCount === 1 ? '' : 's'} adjusted`}
          </Text>

          <View style={styles.metaDivider} />

          <TouchableOpacity onPress={resetFilters} activeOpacity={0.7}>
            <Text style={styles.clearHeaderText}>Reset all</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* SCROLLABLE FIELDS */}
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
      >
        <View style={styles.sectionHeading}>
          <Text style={styles.sectionTitle}>REFINE RESULTS</Text>
          <View style={styles.sectionLine} />
        </View>

        {/* SOFTWARE */}
        <ChoiceChips
          label="Software"
          value={softwareFilter}
          options={softwareOptions}
          onChange={setSoftwareFilter}
          styles={styles}
          theme={theme}
        />

        {/* ORGANISATION TYPE */}
        {(isAdmin || isEmployee) && (
          <FilterDropdown
            id="organisationType"
            label="Organisation type"
            value={orgTypeFilter}
            options={organisationTypeOptions}
            onChange={setOrgTypeFilter}
            styles={styles}
            theme={theme}
            open={openDropdown === 'organisationType'}
            onToggle={toggleDropdown}
            onClose={() => setOpenDropdown(null)}
          />
        )}

        {/* ORGANISATION */}
        {isClient ? (
          <View style={styles.field}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>Organisation</Text>

              <View style={styles.fixedBadge}>
                <Ionicons name="lock-closed" size={10} color={theme.primary} />
                <Text style={styles.fixedText}>FIXED</Text>
              </View>
            </View>

            <View style={styles.organisationCard}>
              <View style={styles.organisationIcon}>
                <Ionicons
                  name="business-outline"
                  size={20}
                  color={theme.primary}
                />
              </View>

              <View style={styles.organisationInfo}>
                <Text style={styles.organisationName} numberOfLines={1}>
                  {clientorganisation || 'Your organisation'}
                </Text>

                <Text style={styles.organisationDescription}>
                  Linked to your account
                </Text>
              </View>

              <Ionicons
                name="checkmark-circle"
                size={20}
                color={theme.primary}
              />
            </View>
          </View>
        ) : (
          <FilterDropdown
            id="organisation"
            label="Organisation"
            value={organisationFilter}
            options={[
              { label: 'All organisations', value: 'all' },
              ...filteredOrganisations.map(item => ({
                label: item.name,
                value: item.name,
              })),
            ]}
            onChange={setorganisationFilter}
            styles={styles}
            theme={theme}
            open={openDropdown === 'organisation'}
            onToggle={toggleDropdown}
            onClose={() => setOpenDropdown(null)}
          />
        )}

        {/* TICKET STATUS */}
        <ChoiceChips
          label="Ticket status"
          value={statusFilter}
          options={statusOptions}
          onChange={setStatusFilter}
          styles={styles}
          theme={theme}
          status
        />

        {/* DATE RANGE (ticket created date) */}
        <ChoiceChips
          label="Created date"
          value={dateFilter}
          options={dateOptions}
          onChange={value => setDateFilter(value as DateFilter)}
          styles={styles}
          theme={theme}
        />

        {dateFilter === 'custom' && (
          <View style={styles.field}>
            <View style={styles.sortContainer}>
              {(['from', 'to'] as const).map(key => {
                const value = key === 'from' ? customFrom : customTo;

                return (
                  <TouchableOpacity
                    key={key}
                    style={[
                      styles.sortOption,
                      activeDatePicker === key && styles.sortOptionSelected,
                    ]}
                    onPress={() =>
                      setActiveDatePicker(current =>
                        current === key ? null : key,
                      )
                    }
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${key} date`}
                  >
                    <View style={styles.sortIcon}>
                      <Ionicons
                        name="calendar-outline"
                        size={17}
                        color={theme.muted}
                      />
                    </View>
                    <View style={styles.sortInfo}>
                      <Text style={styles.sortText}>
                        {key === 'from' ? 'From' : 'To'}
                      </Text>
                      <Text style={styles.sortDescription}>
                        {formatPickerDate(value)}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {activeDatePicker && (
              <DateTimePicker
                value={
                  (activeDatePicker === 'from' ? customFrom : customTo) ||
                  new Date()
                }
                mode="date"
                display={Platform.OS === 'ios' ? 'inline' : 'calendar'}
                minimumDate={
                  activeDatePicker === 'to' && customFrom
                    ? customFrom
                    : undefined
                }
                maximumDate={new Date()}
                onChange={handleDateChange}
              />
            )}
          </View>
        )}

        {/* SORTING */}
        <View style={styles.field}>
          <Text style={styles.label}>Sort tickets</Text>

          <View style={styles.sortContainer}>
            {sortOptions.map(option => {
              const selected = sortFilter === option.value;

              return (
                <TouchableOpacity
                  key={option.value}
                  style={[
                    styles.sortOption,
                    selected && styles.sortOptionSelected,
                  ]}
                  onPress={() => setSortFilter(option.value)}
                  activeOpacity={0.75}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <View
                    style={[
                      styles.sortIcon,
                      selected && styles.sortIconSelected,
                    ]}
                  >
                    <Ionicons
                      name={
                        option.value === 'newest' ? 'arrow-down' : 'arrow-up'
                      }
                      size={17}
                      color={selected ? theme.everWhite : theme.muted}
                    />
                  </View>

                  <View style={styles.sortInfo}>
                    <Text
                      style={[
                        styles.sortText,
                        selected && styles.sortTextSelected,
                      ]}
                    >
                      {option.label}
                    </Text>

                    <Text
                      style={[
                        styles.sortDescription,
                        selected && styles.sortDescriptionSelected,
                      ]}
                    >
                      {option.value === 'newest'
                        ? 'Recently created tickets first'
                        : 'Older tickets first'}
                    </Text>
                  </View>

                  <View
                    style={[
                      styles.sortRadio,
                      selected && styles.sortRadioSelected,
                    ]}
                  >
                    {selected && <View style={styles.sortRadioDot} />}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {isClient && (
          <View style={styles.infoBox}>
            <Ionicons
              name="information-circle-outline"
              size={19}
              color={theme.primary}
            />

            <Text style={styles.infoText}>
              Your organisation is fixed to your account. Use the other filters
              to narrow down your tickets.
            </Text>
          </View>
        )}
      </ScrollView>

      {/* FIXED FOOTER */}
      <View style={styles.footer}>
        <TouchableOpacity
          style={styles.clearButton}
          onPress={resetFilters}
          activeOpacity={0.75}
        >
          <Ionicons name="refresh-outline" size={17} color={theme.text} />
          <Text style={styles.clearButtonText}>Reset</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.applyButton}
          onPress={onApply}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel="Apply filters"
        >
          <Text style={styles.applyButtonText}>Apply filters</Text>

          <Ionicons name="arrow-forward" size={18} color={theme.everWhite} />
        </TouchableOpacity>
      </View>
    </View>
  );
};

/* -------------------------------------------------------
   STYLES
------------------------------------------------------- */

const createStyles = (theme: ReturnType<typeof useTheme>['theme']) =>
  StyleSheet.create({
    // This component is rendered INSIDE the parent's single Modal/bottom sheet.
    // Keep it as content only: no second height, rounded sheet, border, or handle.
    container: {
      flex: 1,
      minHeight: 0,
      backgroundColor: theme.background,
    },

    header: {
      paddingHorizontal: 21,
      paddingBottom: 15,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.divider,
    },

    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },

    heading: {
      flex: 1,
      paddingRight: 12,
    },

    eyebrowRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 6,
    },

    accentMark: {
      width: 16,
      height: 3,
      borderRadius: 3,
      backgroundColor: theme.accent,
      marginRight: 7,
    },

    eyebrow: {
      fontSize: 9,
      fontWeight: '800',
      letterSpacing: 1.3,
      color: theme.primary,
    },

    title: {
      fontSize: 25,
      fontWeight: '800',
      letterSpacing: -0.7,
      color: theme.ink,
    },

    subtitle: {
      fontSize: 12,
      lineHeight: 17,
      marginTop: 4,
      color: theme.muted,
    },

    closeButton: {
      width: 42,
      height: 42,
      borderRadius: 13,
      backgroundColor: theme.white,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
    },

    headerMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 15,
      paddingTop: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.divider,
    },

    metaIcon: {
      width: 25,
      height: 25,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.primarySoft,
      marginRight: 8,
    },

    metaText: {
      flex: 1,
      fontSize: 11,
      fontWeight: '600',
      color: theme.muted,
    },

    metaDivider: {
      width: 1,
      height: 15,
      backgroundColor: theme.divider,
      marginHorizontal: 11,
    },

    clearHeaderText: {
      fontSize: 11,
      fontWeight: '800',
      color: theme.primary,
    },

    scrollView: {
      flex: 1,
      minHeight: 0,
    },

    scrollContent: {
      paddingHorizontal: 21,
      paddingTop: 17,
      paddingBottom: 22,
    },

    sectionHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 19,
    },

    sectionTitle: {
      fontSize: 9,
      fontWeight: '800',
      letterSpacing: 1.2,
      color: theme.muted,
      marginRight: 12,
    },

    sectionLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
      backgroundColor: theme.divider,
    },

    field: {
      marginBottom: 20,
    },

    fieldOpen: {
      zIndex: 20,
      elevation: 8,
      position: 'relative',
    },

    label: {
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.1,
      color: theme.text,
      marginBottom: 9,
    },

    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 9,
    },

    /* Chips */

    chipsContainer: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },

    chip: {
      minHeight: 39,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 13,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.input,
    },

    chipSelected: {
      backgroundColor: theme.primary,
      borderColor: theme.primary,
    },

    chipCheck: {
      marginRight: 5,
    },

    chipText: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.text,
    },

    chipTextSelected: {
      color: theme.everWhite,
      fontWeight: '800',
    },

    statusDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      marginRight: 7,
    },

    /* Dropdown trigger */

    dropdown: {
      minHeight: 49,
      paddingLeft: 14,
      paddingRight: 10,
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.input,
    },

    dropdownOpen: {
      borderColor: theme.primary,
      borderBottomLeftRadius: 8,
      borderBottomRightRadius: 8,
    },

    dropdownValue: {
      flex: 1,
      fontSize: 13,
      fontWeight: '600',
      color: theme.ink,
    },

    dropdownIcon: {
      width: 29,
      height: 29,
      marginLeft: 10,
      borderRadius: 9,
      backgroundColor: theme.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },

    dropdownIconOpen: {
      backgroundColor: theme.primarySoft,
    },

    /* Inline dropdown panel */

    inlineOptions: {
      marginTop: 4,
      elevation: 4,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.white,
      overflow: 'hidden',
    },

    optionsCaption: {
      minHeight: 35,
      paddingHorizontal: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.divider,
      backgroundColor: theme.white,
    },

    optionsCaptionText: {
      fontSize: 9,
      fontWeight: '800',
      letterSpacing: 0.8,
      color: theme.muted,
    },

    optionsCount: {
      fontSize: 10,
      fontWeight: '600',
      color: theme.muted,
    },

    optionsContent: {
      padding: 6,
    },

    inlineOption: {
      minHeight: 43,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 9,
      paddingVertical: 9,
      borderRadius: 9,
      marginBottom: 3,
    },

    inlineOptionSelected: {
      backgroundColor: theme.primarySoft,
    },

    optionPressed: {
      opacity: 0.7,
    },

    optionMarker: {
      width: 20,
      height: 20,
      borderRadius: 7,
      borderWidth: 1,
      borderColor: theme.border,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 10,
    },

    optionMarkerSelected: {
      backgroundColor: theme.primary,
      borderColor: theme.primary,
    },

    inlineOptionText: {
      flex: 1,
      fontSize: 12,
      fontWeight: '600',
      color: theme.text,
    },

    inlineOptionTextSelected: {
      color: theme.primary,
      fontWeight: '800',
    },

    selectedLabel: {
      paddingHorizontal: 6,
      paddingVertical: 4,
      borderRadius: 5,
      backgroundColor: theme.orangeSoft,
      marginLeft: 6,
    },

    selectedLabelText: {
      fontSize: 8,
      fontWeight: '800',
      letterSpacing: 0.2,
      color: theme.primary,
    },

    /* Organisation */

    fixedBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: 7,
      backgroundColor: theme.primarySoft,
    },

    fixedText: {
      fontSize: 9,
      fontWeight: '800',
      letterSpacing: 0.5,
      color: theme.primary,
    },

    organisationCard: {
      minHeight: 58,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.input,
    },

    organisationIcon: {
      width: 36,
      height: 36,
      borderRadius: 10,
      backgroundColor: theme.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
    },

    organisationInfo: {
      flex: 1,
      marginLeft: 10,
      marginRight: 8,
    },

    organisationName: {
      fontSize: 12,
      fontWeight: '800',
      color: theme.ink,
    },

    organisationDescription: {
      marginTop: 3,
      fontSize: 10,
      color: theme.muted,
    },

    /* Sort rows */

    sortContainer: {
      gap: 8,
    },

    sortOption: {
      minHeight: 59,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 10,
      paddingVertical: 9,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.input,
    },

    sortOptionSelected: {
      backgroundColor: theme.primarySoft,
      borderColor: theme.primary,
    },

    sortIcon: {
      width: 34,
      height: 34,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.primarySoft,
    },

    sortIconSelected: {
      backgroundColor: theme.primary,
    },

    sortInfo: {
      flex: 1,
      marginHorizontal: 10,
    },

    sortText: {
      fontSize: 12,
      fontWeight: '700',
      color: theme.text,
    },

    sortTextSelected: {
      color: theme.primary,
    },

    sortDescription: {
      fontSize: 10,
      marginTop: 3,
      color: theme.muted,
    },

    sortDescriptionSelected: {
      color: theme.primaryDark,
    },

    sortRadio: {
      width: 18,
      height: 18,
      borderRadius: 9,
      borderWidth: 1.5,
      borderColor: theme.light,
      alignItems: 'center',
      justifyContent: 'center',
    },

    sortRadioSelected: {
      borderColor: theme.primary,
    },

    sortRadioDot: {
      width: 9,
      height: 9,
      borderRadius: 5,
      backgroundColor: theme.primary,
    },

    /* Client information */

    infoBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      padding: 12,
      borderRadius: 12,
      backgroundColor: theme.blueSoft,
      borderWidth: 1,
      borderColor: theme.border,
    },

    infoText: {
      flex: 1,
      marginLeft: 9,
      fontSize: 11,
      lineHeight: 17,
      color: theme.text,
    },

    /* Footer */

    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 18,
      paddingTop: 12,
      paddingBottom: 18,
      backgroundColor: theme.background,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.divider,
    },

    clearButton: {
      minWidth: 91,
      height: 49,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      paddingHorizontal: 13,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.input,
    },

    clearButtonText: {
      fontSize: 12,
      fontWeight: '800',
      color: theme.text,
    },

    applyButton: {
      flex: 1,
      minHeight: 49,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      paddingHorizontal: 14,
      borderRadius: 12,
      backgroundColor: theme.primary,
    },

    applyButtonText: {
      fontSize: 13,
      fontWeight: '800',
      letterSpacing: 0.1,
      color: theme.everWhite,
    },
  });

export default Filter;

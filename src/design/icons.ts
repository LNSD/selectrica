import type { LucideIcon, LucideProps } from 'lucide-react-native';
import ActivityModule from 'lucide-react-native/icons/activity';
import ArchiveModule from 'lucide-react-native/icons/archive';
import ArchiveRestoreModule from 'lucide-react-native/icons/archive-restore';
import ArrowLeftModule from 'lucide-react-native/icons/arrow-left';
import ArrowUpModule from 'lucide-react-native/icons/arrow-up';
import ArrowUpLeftModule from 'lucide-react-native/icons/arrow-up-left';
import BookOpenModule from 'lucide-react-native/icons/book-open';
import BotModule from 'lucide-react-native/icons/bot';
import CheckModule from 'lucide-react-native/icons/check';
import ChevronDownModule from 'lucide-react-native/icons/chevron-down';
import ChevronLeftModule from 'lucide-react-native/icons/chevron-left';
import ChevronRightModule from 'lucide-react-native/icons/chevron-right';
import ChevronUpModule from 'lucide-react-native/icons/chevron-up';
import ChevronsUpDownModule from 'lucide-react-native/icons/chevrons-up-down';
import CircleModule from 'lucide-react-native/icons/circle';
import CircleAlertModule from 'lucide-react-native/icons/circle-alert';
import CircleCheckModule from 'lucide-react-native/icons/circle-check';
import CircleMinusModule from 'lucide-react-native/icons/circle-minus';
import CirclePauseModule from 'lucide-react-native/icons/circle-pause';
import CircleQuestionMarkModule from 'lucide-react-native/icons/circle-question-mark';
import CircleStopModule from 'lucide-react-native/icons/circle-stop';
import CircleXModule from 'lucide-react-native/icons/circle-x';
import ClockModule from 'lucide-react-native/icons/clock';
import ClockExclamationPointModule from 'lucide-react-native/icons/clock-exclamation-point';
import CloudModule from 'lucide-react-native/icons/cloud';
import CloudOffModule from 'lucide-react-native/icons/cloud-off';
import ContrastModule from 'lucide-react-native/icons/contrast';
import CopyModule from 'lucide-react-native/icons/copy';
import EllipsisModule from 'lucide-react-native/icons/ellipsis';
import ExternalLinkModule from 'lucide-react-native/icons/external-link';
import FileTextModule from 'lucide-react-native/icons/file-text';
import GitMergeModule from 'lucide-react-native/icons/git-merge';
import GitPullRequestModule from 'lucide-react-native/icons/git-pull-request';
import GitPullRequestClosedModule from 'lucide-react-native/icons/git-pull-request-closed';
import GitPullRequestDraftModule from 'lucide-react-native/icons/git-pull-request-draft';
import HourglassModule from 'lucide-react-native/icons/hourglass';
import ImageModule from 'lucide-react-native/icons/image';
import ImagePlusModule from 'lucide-react-native/icons/image-plus';
import InfoModule from 'lucide-react-native/icons/info';
import ListEndModule from 'lucide-react-native/icons/list-end';
import ListFilterModule from 'lucide-react-native/icons/list-filter';
import LoaderCircleModule from 'lucide-react-native/icons/loader-circle';
import LockModule from 'lucide-react-native/icons/lock';
import LockOpenModule from 'lucide-react-native/icons/lock-open';
import LogOutModule from 'lucide-react-native/icons/log-out';
import MenuModule from 'lucide-react-native/icons/menu';
import MessageCircleModule from 'lucide-react-native/icons/message-circle';
import MonitorModule from 'lucide-react-native/icons/monitor';
import MoonModule from 'lucide-react-native/icons/moon';
import OctagonXModule from 'lucide-react-native/icons/octagon-x';
import PencilModule from 'lucide-react-native/icons/pencil';
import PinModule from 'lucide-react-native/icons/pin';
import PinOffModule from 'lucide-react-native/icons/pin-off';
import RefreshCwModule from 'lucide-react-native/icons/refresh-cw';
import SearchModule from 'lucide-react-native/icons/search';
import ServerModule from 'lucide-react-native/icons/server';
import ServerOffModule from 'lucide-react-native/icons/server-off';
import SettingsModule from 'lucide-react-native/icons/settings';
import SmartphoneModule from 'lucide-react-native/icons/smartphone';
import SquarePenModule from 'lucide-react-native/icons/square-pen';
import SquareTerminalModule from 'lucide-react-native/icons/square-terminal';
import SunModule from 'lucide-react-native/icons/sun';
import TagModule from 'lucide-react-native/icons/tag';
import TrashModule from 'lucide-react-native/icons/trash-2';
import TriangleAlertModule from 'lucide-react-native/icons/triangle-alert';
import UserModule from 'lucide-react-native/icons/user';
import UsersRoundModule from 'lucide-react-native/icons/users-round';
import WifiModule from 'lucide-react-native/icons/wifi';
import WifiOffModule from 'lucide-react-native/icons/wifi-off';
import XModule from 'lucide-react-native/icons/x';
import ZoomInModule from 'lucide-react-native/icons/zoom-in';
import ZoomOutModule from 'lucide-react-native/icons/zoom-out';
import { createElement } from 'react';
import Svg, { Path } from 'react-native-svg';

// The Lucide icons the design system draws (adr-016 decision 5), each imported from its own file. The package's
// index holds every icon, which the test transform compiles slowly enough to time out on a busy CI runner.

// A CommonJS load of one icon file, as the screen tests make, yields its module rather than its default export.
const icon = (loaded: LucideIcon): LucideIcon =>
  'default' in loaded ? (loaded as unknown as { readonly default: LucideIcon }).default : loaded;

export const Activity = icon(ActivityModule);
export const Archive = icon(ArchiveModule);
export const ArchiveRestore = icon(ArchiveRestoreModule);
export const ArrowLeft = icon(ArrowLeftModule);
export const ArrowUp = icon(ArrowUpModule);
export const ArrowUpLeft = icon(ArrowUpLeftModule);
export const BookOpen = icon(BookOpenModule);
export const Bot = icon(BotModule);
export const Chat = icon(MessageCircleModule);
export const Check = icon(CheckModule);
export const ChevronDown = icon(ChevronDownModule);
export const ChevronLeft = icon(ChevronLeftModule);
export const ChevronRight = icon(ChevronRightModule);
export const ChevronUp = icon(ChevronUpModule);
export const ChevronsUpDown = icon(ChevronsUpDownModule);
export const Circle = icon(CircleModule);
export const CircleAlert = icon(CircleAlertModule);
export const CircleCheck = icon(CircleCheckModule);
export const CircleMinus = icon(CircleMinusModule);
export const CirclePause = icon(CirclePauseModule);
export const CircleQuestionMark = icon(CircleQuestionMarkModule);
export const CircleStop = icon(CircleStopModule);
export const CircleX = icon(CircleXModule);
export const Clock = icon(ClockModule);
export const ClockExclamationPoint = icon(ClockExclamationPointModule);
export const Cloud = icon(CloudModule);
export const CloudOff = icon(CloudOffModule);
export const Contrast = icon(ContrastModule);
export const Copy = icon(CopyModule);
export const Ellipsis = icon(EllipsisModule);
export const ExternalLink = icon(ExternalLinkModule);
export const FileText = icon(FileTextModule);
export const GitMerge = icon(GitMergeModule);
export const GitPullRequest = icon(GitPullRequestModule);
export const GitPullRequestClosed = icon(GitPullRequestClosedModule);
export const GitPullRequestDraft = icon(GitPullRequestDraftModule);
export const Hourglass = icon(HourglassModule);
/** Not `Image`, which is React Native's. */
export const ImageIcon = icon(ImageModule);
export const ImagePlus = icon(ImagePlusModule);
export const Info = icon(InfoModule);
export const ListEnd = icon(ListEndModule);
export const ListFilter = icon(ListFilterModule);
export const LoaderCircle = icon(LoaderCircleModule);
export const Lock = icon(LockModule);
export const LockOpen = icon(LockOpenModule);
export const LogOut = icon(LogOutModule);
export const Menu = icon(MenuModule);
export const Monitor = icon(MonitorModule);
export const Moon = icon(MoonModule);
export const OctagonX = icon(OctagonXModule);
export const Pencil = icon(PencilModule);
export const Pin = icon(PinModule);
export const PinOff = icon(PinOffModule);
export const RefreshCw = icon(RefreshCwModule);
export const Search = icon(SearchModule);
export const Server = icon(ServerModule);
export const ServerOff = icon(ServerOffModule);
export const Settings = icon(SettingsModule);
export const Smartphone = icon(SmartphoneModule);
export const SquarePen = icon(SquarePenModule);
export const SquareTerminal = icon(SquareTerminalModule);
export const Sun = icon(SunModule);
export const Tag = icon(TagModule);
export const Trash = icon(TrashModule);
export const TriangleAlert = icon(TriangleAlertModule);
export const User = icon(UserModule);
/** The one glyph Lucide does not draw as it is: its `copy`, two tiles, with the eyes of its `bot` on the front one. */
export const Team = ((props: LucideProps) =>
  createElement(
    Copy,
    props,
    createElement(Path, { key: 'left eye', d: 'M12.5 14v2' }),
    createElement(Path, { key: 'right eye', d: 'M17.5 14v2' }),
  )) as unknown as LucideIcon;
/** The app's own glyph for what starts by itself: a turning arrow around a bolt, on Lucide's grid and with its stroke. */
export const Auto = (({
  size = 24,
  color,
  strokeWidth = 2,
  absoluteStrokeWidth = false,
}: LucideProps) => {
  const stroke = absoluteStrokeWidth ? (Number(strokeWidth) * 24) / Number(size) : strokeWidth;
  const line = {
    fill: 'none',
    stroke: color,
    strokeWidth: stroke,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const;
  return createElement(
    Svg,
    { width: size, height: size, viewBox: '0 0 24 24' },
    createElement(Path, { key: 'turn', ...line, d: 'M20.5 12a8.5 8.5 0 1 1-2.6-6.1l2.6 2.6' }),
    createElement(Path, { key: 'head', ...line, d: 'M20.5 3.5v5h-5' }),
    createElement(Path, {
      key: 'bolt',
      fill: color,
      d: 'M12.9 7.2l-3.7 5.4h2.9l-1 4.2 3.7-5.4h-2.9z',
    }),
  );
}) as unknown as LucideIcon;
export const UsersRound = icon(UsersRoundModule);
export const Wifi = icon(WifiModule);
export const WifiOff = icon(WifiOffModule);
export const X = icon(XModule);
export const ZoomIn = icon(ZoomInModule);
export const ZoomOut = icon(ZoomOutModule);

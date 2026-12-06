import React from 'react';
import {
  Zap,
  Cable,
  Headphones,
  Smartphone,
  Layers,
  Tablet,
  Battery,
  Speaker,
  Bluetooth,
  Sparkles,
  Wrench,
  Cpu,
  Shield,
  Watch,
  Package,
  Tag,
  HardDrive,
  Wifi,
  Camera,
  Monitor,
  Power,
  MemoryStick,
  type LucideIcon
} from 'lucide-react';

const ICON_MAP: Record<string, LucideIcon> = {
  Zap,
  Cable,
  Headphones,
  Smartphone,
  Layers,
  Tablet,
  Battery,
  Speaker,
  Bluetooth,
  Sparkles,
  Wrench,
  Cpu,
  Shield,
  Watch,
  Package,
  Tag,
  HardDrive,
  Wifi,
  Camera,
  Monitor,
  Power,
  MemoryStick
};

interface CategoryIconProps {
  name: string;
  className?: string;
  size?: number;
}

export const CategoryIcon: React.FC<CategoryIconProps> = React.memo(
  ({ name, className = '', size = 20 }) => {
    const IconComponent = ICON_MAP[name] || Layers;
    return <IconComponent className={className} size={size} />;
  }
);

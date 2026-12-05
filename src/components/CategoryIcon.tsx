import React from 'react';
import * as Icons from 'lucide-react';

interface CategoryIconProps {
  name: string;
  className?: string;
  size?: number;
}

export const CategoryIcon: React.FC<CategoryIconProps> = ({ name, className = '', size = 20 }) => {
  // Safe mapping of standard icon names from lucide-react
  const IconComponent = (Icons as any)[name];

  if (IconComponent) {
    return <IconComponent className={className} size={size} />;
  }

  // Fallback to Layers if not found
  return <Icons.Layers className={className} size={size} />;
};

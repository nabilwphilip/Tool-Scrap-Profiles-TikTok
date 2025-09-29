import React, { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Crosshair, Upload, FileDown, Play, Image } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';

interface ProfileData {
  url: string;
  username: string;
  followers: number;
  following: number;
  likes: number;
  profileImage: string;
  status: 'pending' | 'success' | 'error';
}

const TikTokHunter = () => {
  const [urls, setUrls] = useState('');
  const [profiles, setProfiles] = useState<ProfileData[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [totalProfiles, setTotalProfiles] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const extractUsername = (url: string): string => {
    try {
      const match = url.match(/tiktok\.com\/@([^/?]+)/);
      return match ? match[1] : url;
    } catch {
      return url;
    }
  };

  const parseFormattedNumber = (str: string): number => {
    if (!str) return 0;
    const cleanStr = str.toLowerCase().replace(/[,\s]/g, '');
    const num = parseFloat(cleanStr);
    
    if (cleanStr.includes('b')) return Math.round(num * 1000000000);
    if (cleanStr.includes('m')) return Math.round(num * 1000000);
    if (cleanStr.includes('k')) return Math.round(num * 1000);
    return Math.round(num);
  };

  const corsProxies = [
    'https://api.allorigins.win/get?url=',
    'https://cors-anywhere.herokuapp.com/',
    'https://api.codetabs.com/v1/proxy?quest='
  ];

  const fetchProfileData = async (url: string): Promise<ProfileData> => {
    const username = extractUsername(url);
    
    // Try multiple CORS proxies for better reliability
    for (let i = 0; i < corsProxies.length; i++) {
      try {
        const proxyUrl = corsProxies[i] + encodeURIComponent(url);
        const response = await fetch(proxyUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_7_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.2 Mobile/15E148 Safari/604.1'
          }
        });
        
        if (!response.ok) {
          throw new Error(`Failed to fetch: ${response.status}`);
        }
        
        const data = corsProxies[i].includes('allorigins') ? await response.json() : await response.text();
        const htmlContent = corsProxies[i].includes('allorigins') ? data.contents : data;
        
        // Parse HTML to extract profile data
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlContent, 'text/html');
        
        let followers = 0;
        let following = 0;
        let likes = 0;
        let profileImage = '';
        
        // Method 1: Extract from JSON data in script tags
        const scripts = doc.querySelectorAll('script');
        for (const script of scripts) {
          const content = script.textContent || '';
          
          // Look for user data in various JSON formats
          if (content.includes('__UNIVERSAL_DATA_FOR_REHYDRATION__') || content.includes('webapp.user-detail')) {
            try {
              // Extract structured data
              const jsonMatch = content.match(/\{.*"userDetail".*\}/s) || content.match(/\{.*"user".*"stats".*\}/s);
              if (jsonMatch) {
                const jsonData = JSON.parse(jsonMatch[0]);
                
                // Navigate through possible data structures
                const userData = jsonData.userDetail?.user || jsonData.user || jsonData;
                const stats = userData.stats || userData.statsV2 || {};
                
                followers = stats.followerCount || stats.followers || 0;
                following = stats.followingCount || stats.following || 0;
                likes = stats.heartCount || stats.heart || stats.diggCount || 0;
                
                // Extract profile image
                profileImage = userData.avatarLarger || userData.avatarMedium || userData.avatar || '';
              }
            } catch (error) {
              console.log('JSON parsing failed, trying alternative methods');
            }
          }
          
          // Alternative JSON patterns
          if (followers === 0 && (content.includes('followerCount') || content.includes('followingCount'))) {
            try {
              const followerMatch = content.match(/"followerCount":(\d+)/);
              const followingMatch = content.match(/"followingCount":(\d+)/);
              const likesMatch = content.match(/"heartCount":(\d+)|"diggCount":(\d+)/);
              const imageMatch = content.match(/"avatarLarger":"([^"]+)"|"avatarMedium":"([^"]+)"/);
              
              if (followerMatch) followers = parseInt(followerMatch[1]);
              if (followingMatch) following = parseInt(followingMatch[1]);
              if (likesMatch) likes = parseInt(likesMatch[1] || likesMatch[2]);
              if (imageMatch) profileImage = imageMatch[1] || imageMatch[2] || '';
            } catch (error) {
              console.log('Regex JSON parsing failed');
            }
          }
        }
        
        // Method 2: Extract from meta tags
        if (followers === 0) {
          const ogImage = doc.querySelector('meta[property="og:image"]')?.getAttribute('content');
          const twitterImage = doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content');
          profileImage = ogImage || twitterImage || '';
          
          // Try to parse from meta descriptions or other structured data
          const description = doc.querySelector('meta[name="description"]')?.getAttribute('content') || '';
          const ogDesc = doc.querySelector('meta[property="og:description"]')?.getAttribute('content') || '';
          const fullDesc = description + ' ' + ogDesc;
          
          const followerMatch = fullDesc.match(/(\d+(?:\.\d+)?[KMB]?)\s*(?:followers?|粉丝)/i);
          const followingMatch = fullDesc.match(/(\d+(?:\.\d+)?[KMB]?)\s*(?:following|关注)/i);
          const likesMatch = fullDesc.match(/(\d+(?:\.\d+)?[KMB]?)\s*(?:likes?|赞)/i);
          
          if (followerMatch) followers = parseFormattedNumber(followerMatch[1]);
          if (followingMatch) following = parseFormattedNumber(followingMatch[1]);
          if (likesMatch) likes = parseFormattedNumber(likesMatch[1]);
        }
        
        // Method 3: Parse from visible elements and text content
        if (followers === 0) {
          const textContent = doc.body.textContent || '';
          
          // More comprehensive regex patterns
          const patterns = [
            { type: 'followers', regex: /(\d+(?:\.\d+)?[KMB]?)\s*(?:followers?|粉丝|フォロワー)/i },
            { type: 'following', regex: /(\d+(?:\.\d+)?[KMB]?)\s*(?:following|关注|フォロー中)/i },
            { type: 'likes', regex: /(\d+(?:\.\d+)?[KMB]?)\s*(?:likes?|赞|いいね)/i }
          ];
          
          patterns.forEach(pattern => {
            const match = textContent.match(pattern.regex);
            if (match) {
              const value = parseFormattedNumber(match[1]);
              if (pattern.type === 'followers') followers = value;
              else if (pattern.type === 'following') following = value;
              else if (pattern.type === 'likes') likes = value;
            }
          });
          
          // Try to find profile image from img tags
          if (!profileImage) {
            const avatarImg = doc.querySelector('img[alt*="avatar"], img[class*="avatar"], img[src*="avatar"]');
            profileImage = avatarImg?.getAttribute('src') || '';
          }
        }
        
        // Validate and clean profile image URL
        if (profileImage && !profileImage.startsWith('http')) {
          if (profileImage.startsWith('//')) {
            profileImage = 'https:' + profileImage;
          } else if (profileImage.startsWith('/')) {
            profileImage = 'https://www.tiktok.com' + profileImage;
          }
        }
        
        return {
          url,
          username,
          followers,
          following,
          likes,
          profileImage,
          status: 'success'
        };
        
      } catch (error) {
        console.error(`Error with proxy ${i + 1}:`, error);
        if (i === corsProxies.length - 1) {
          // Last proxy failed, return error state
          return {
            url,
            username,
            followers: 0,
            following: 0,
            likes: 0,
            profileImage: '',
            status: 'error'
          };
        }
        // Try next proxy
        continue;
      }
    }
    
    // Fallback return (should not reach here)
    return {
      url,
      username,
      followers: 0,
      following: 0,
      likes: 0,
      profileImage: '',
      status: 'error'
    };
  };

  const processUrls = async () => {
    const urlList = urls
      .split('\n')
      .map(u => u.trim())
      .filter(u => u.length > 0);

    if (urlList.length === 0) {
      toast({
        title: "No URLs Found",
        description: "Please enter at least one TikTok profile URL to hunt",
        variant: "destructive",
      });
      return;
    }

    setIsProcessing(true);
    setProgress(0);
    setCurrentIndex(0);
    setTotalProfiles(urlList.length);
    const results: ProfileData[] = [];

    toast({
      title: "Hunt Started! 🎯",
      description: `Beginning hunt for ${urlList.length} profiles...`,
    });

    for (let i = 0; i < urlList.length; i++) {
      const url = urlList[i];
      const username = extractUsername(url);
      setCurrentIndex(i + 1);
      
      try {
        const data = await fetchProfileData(url);
        results.push(data);
        
        if (data.status === 'success') {
          toast({
            title: "Target Acquired! ✅",
            description: `@${username}: ${data.followers.toLocaleString()} followers`,
          });
        }
      } catch (error) {
        results.push({
          url,
          username,
          followers: 0,
          following: 0,
          likes: 0,
          profileImage: '',
          status: 'error'
        });
        toast({
          title: "Target Missed ❌",
          description: `Failed to extract data for @${username}`,
          variant: "destructive",
        });
      }
      
      setProgress(((i + 1) / urlList.length) * 100);
      setProfiles([...results]);
      
      // Add small delay to avoid rate limiting
      if (i < urlList.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
    }

    setIsProcessing(false);
    const successCount = results.filter(r => r.status === 'success').length;
    
    toast({
      title: "Hunt Complete! 🏆",
      description: `Successfully hunted ${successCount} out of ${urlList.length} targets`,
    });
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      setUrls(text);
      const urlCount = text.split('\n').filter(u => u.trim().length > 0).length;
      toast({
        title: "Targets Loaded 📁",
        description: `Loaded ${urlCount} profile URLs from file`,
      });
    };
    reader.readAsText(file);
  };

  const exportToExcel = () => {
    if (profiles.length === 0) {
      toast({
        title: "No Data",
        description: "No profile data available to export",
        variant: "destructive",
      });
      return;
    }

    const exportData = profiles.map(profile => ({
      'TikTok URL': profile.url,
      'Username': profile.username,
      'Followers': profile.followers.toLocaleString(),
      'Following': profile.following.toLocaleString(),
      'Likes': profile.likes.toLocaleString(),
      'Profile Image': profile.profileImage,
      'Status': profile.status
    }));

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'The Hunter Results');

    const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });

    const now = new Date();
    const filename = `the_hunter_tiktok_${now.getFullYear()}${(now.getMonth() + 1).toString().padStart(2, '0')}${now.getDate().toString().padStart(2, '0')}_${now.getHours().toString().padStart(2, '0')}${now.getMinutes().toString().padStart(2, '0')}.xlsx`;
    
    saveAs(blob, filename);

    toast({
      title: "Hunt Complete! 🎯",
      description: `Data exported to ${filename}`,
    });
  };

  const formatNumber = (num: number): string => {
    if (num >= 1000000000) return (num / 1000000000).toFixed(1) + 'B';
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
    return num.toString();
  };

  return (
    <div className="min-h-screen bg-gradient-dark p-4">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <Card className="hunter-card border-primary/30">
          <CardHeader className="text-center">
            <div className="flex items-center justify-center gap-3 mb-4">
              <Crosshair className="h-10 w-10 text-primary hunter-glow" />
              <CardTitle className="text-4xl font-bold bg-gradient-hunter bg-clip-text text-transparent">
                The Hunter
              </CardTitle>
            </div>
            <CardDescription className="text-lg text-muted-foreground">
              Professional TikTok profile analytics • Extract followers, following, likes & profile images
            </CardDescription>
          </CardHeader>
        </Card>

        {/* Input Section */}
        <Card className="hunter-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Crosshair className="h-5 w-5 text-primary" />
              Target Selection
            </CardTitle>
            <CardDescription>
              Enter TikTok profile URLs (one per line) or upload a text file
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <Textarea
                placeholder="https://www.tiktok.com/@username1&#10;https://www.tiktok.com/@username2&#10;https://www.tiktok.com/@username3"
                value={urls}
                onChange={(e) => setUrls(e.target.value)}
                rows={6}
                className="resize-none bg-input/50 border-primary/20 focus:border-primary"
              />

              <div className="flex items-center gap-4 flex-wrap">
                <div className="flex items-center gap-2">
                  <Input
                    ref={fileInputRef}
                    type="file"
                    accept=".txt"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <Button
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-2 border-primary/30 hover:bg-primary/10"
                  >
                    <Upload className="h-4 w-4" />
                    Upload File
                  </Button>
                </div>

                <Button
                  onClick={processUrls}
                  disabled={!urls.trim() || isProcessing}
                  className="flex items-center gap-2 bg-gradient-hunter hover:shadow-hunter transition-all duration-300"
                >
                  <Play className="h-4 w-4" />
                  {isProcessing ? 'Hunting...' : 'Start Hunt'}
                </Button>

                {profiles.length > 0 && (
                  <Button
                    variant="secondary"
                    onClick={exportToExcel}
                    className="flex items-center gap-2 bg-accent hover:bg-accent/80"
                  >
                    <FileDown className="h-4 w-4" />
                    Export Excel
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Progress */}
        {isProcessing && (
          <Card className="hunter-card border-primary/40">
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <Crosshair className="h-5 w-5 text-primary animate-pulse" />
                Hunt in Progress
              </CardTitle>
              <CardDescription>
                Tracking targets... {currentIndex} of {totalProfiles}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Progress value={progress} className="w-full h-3 bg-secondary" />
            </CardContent>
          </Card>
        )}

        {/* Results */}
        {profiles.length > 0 && (
          <Card className="hunter-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Crosshair className="h-5 w-5 text-primary" />
                Hunt Results ({profiles.length})
              </CardTitle>
              <CardDescription>
                Profile data extraction results with images and export capability
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="rounded-md border border-primary/20 overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-secondary/50">
                      <TableHead>Profile</TableHead>
                      <TableHead>Username</TableHead>
                      <TableHead>Followers</TableHead>
                      <TableHead>Following</TableHead>
                      <TableHead>Likes</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {profiles.map((profile, index) => (
                      <TableRow key={index} className="hover:bg-secondary/30 transition-colors">
                        <TableCell className="max-w-xs">
                          <div className="flex items-center gap-3">
                            {profile.profileImage ? (
                              <img 
                                src={profile.profileImage} 
                                alt={`${profile.username} avatar`}
                                className="w-10 h-10 rounded-full object-cover border border-primary/30"
                                onError={(e) => {
                                  const target = e.target as HTMLImageElement;
                                  target.style.display = 'none';
                                }}
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-full bg-secondary border border-primary/30 flex items-center justify-center">
                                <Image className="w-4 h-4 text-muted-foreground" />
                              </div>
                            )}
                            <div className="truncate">
                              <a 
                                href={profile.url} 
                                target="_blank" 
                                rel="noopener noreferrer"
                                className="text-primary hover:underline text-sm"
                              >
                                View Profile
                              </a>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="font-medium">@{profile.username}</TableCell>
                        <TableCell className="text-primary font-semibold">{formatNumber(profile.followers)}</TableCell>
                        <TableCell className="text-accent">{formatNumber(profile.following)}</TableCell>
                        <TableCell className="text-primary-glow">{formatNumber(profile.likes)}</TableCell>
                        <TableCell>
                          <Badge 
                            variant={profile.status === 'success' ? 'default' : 'destructive'}
                            className={profile.status === 'success' ? 'bg-primary/20 text-primary border-primary/40' : ''}
                          >
                            {profile.status}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
};

export default TikTokHunter;
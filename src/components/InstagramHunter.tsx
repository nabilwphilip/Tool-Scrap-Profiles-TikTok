import React, { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Camera, Upload, FileDown, Play, Image } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';

interface InstagramProfileData {
  url: string;
  username: string;
  followers: number;
  following: number;
  posts: number;
  profileImage: string;
  status: 'pending' | 'success' | 'error';
}

const InstagramHunter = () => {
  const [urls, setUrls] = useState('');
  const [profiles, setProfiles] = useState<InstagramProfileData[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [totalProfiles, setTotalProfiles] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const extractUsername = (url: string): string => {
    try {
      const match = url.match(/instagram\.com\/([^/?]+)/);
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
    
    return Math.round(num) || 0;
  };

  const formatNumber = (num: number): string => {
    if (num >= 1000000000) return (num / 1000000000).toFixed(1) + 'B';
    if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
    return num.toString();
  };

  const extractSocialTrackerData = (html: string, url: string, username: string): InstagramProfileData => {
    let followers = 0;
    let following = 0;
    let posts = 0;
    let profileImage = '';

    // If the page is still loading, return empty data
    if (html.includes('Connecting to Instagram') || html.includes('animate-spin')) {
      throw new Error('Social tracker is loading');
    }

    try {
      // Look for JSON data in script tags
      const scriptMatches = html.match(/<script[^>]*>[\s\S]*?<\/script>/gi);
      if (scriptMatches) {
        for (const script of scriptMatches) {
          try {
            const jsonMatch = script.match(/{[\s\S]*followers[\s\S]*}/i);
            if (jsonMatch) {
              const data = JSON.parse(jsonMatch[0]);
              if (data.followers) followers = parseInt(data.followers);
              if (data.following) following = parseInt(data.following);
              if (data.posts) posts = parseInt(data.posts);
            }
          } catch (e) {
            // Continue parsing
          }
        }
      }

      // Extract from text content with better patterns
      const patterns = [
        /(\d+(?:[\.,]\d+)*[KMB]?)\s*followers/i,
        /followers[:\s]*(\d+(?:[\.,]\d+)*[KMB]?)/i,
        /"followers"[:\s]*(\d+)/i
      ];

      for (const pattern of patterns) {
        const match = html.match(pattern);
        if (match && followers === 0) {
          followers = parseFormattedNumber(match[1]);
          break;
        }
      }

    } catch (error) {
      console.error('Error extracting social tracker data:', error);
    }

    return {
      url,
      username,
      followers,
      following,
      posts,
      profileImage,
      status: followers > 0 ? 'success' : 'error'
    };
  };

  const extractInstagramData = (html: string, url: string): InstagramProfileData => {
    const username = extractUsername(url);
    
    // Initialize with defaults
    let followers = 0;
    let following = 0;
    let posts = 0;
    let profileImage = '';

    try {
      // Method 1: Extract from window._sharedData
      const sharedDataMatch = html.match(/window\._sharedData\s*=\s*({.+?});/);
      if (sharedDataMatch) {
        try {
          const sharedData = JSON.parse(sharedDataMatch[1]);
          const user = sharedData?.entry_data?.ProfilePage?.[0]?.graphql?.user;
          if (user) {
            followers = user.edge_followed_by?.count || 0;
            following = user.edge_follow?.count || 0;
            posts = user.edge_owner_to_timeline_media?.count || 0;
            profileImage = user.profile_pic_url || user.profile_pic_url_hd || '';
          }
        } catch (e) {
          console.warn('Failed to parse _sharedData:', e);
        }
      }

      // Method 2: Extract from JSON-LD structured data
      const jsonLdMatches = html.match(/<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gi);
      if (jsonLdMatches && followers === 0) {
        for (const script of jsonLdMatches) {
          try {
            const jsonContent = script.replace(/<script[^>]*>/, '').replace(/<\/script>/, '');
            const data = JSON.parse(jsonContent);
            
            if (data.interactionStatistic) {
              data.interactionStatistic.forEach((stat: any) => {
                if (stat.interactionType === 'http://schema.org/FollowAction') {
                  followers = parseInt(stat.userInteractionCount) || 0;
                }
              });
            }
          } catch (e) {
            // Continue to next script tag
          }
        }
      }

      // Method 3: Extract from meta tags
      const metaPatterns = [
        { pattern: /<meta[^>]*property="instagram:followers"[^>]*content="([^"]*)"[^>]*>/i, type: 'followers' },
        { pattern: /<meta[^>]*property="instagram:following"[^>]*content="([^"]*)"[^>]*>/i, type: 'following' },
        { pattern: /<meta[^>]*property="og:description"[^>]*content="([^"]*)"[^>]*>/i, type: 'description' }
      ];

      metaPatterns.forEach(({ pattern, type }) => {
        const match = html.match(pattern);
        if (match) {
          if (type === 'followers' && followers === 0) {
            followers = parseFormattedNumber(match[1]);
          } else if (type === 'following' && following === 0) {
            following = parseFormattedNumber(match[1]);
          } else if (type === 'description') {
            // Parse description like "1.2M Followers, 245 Following, 1,234 Posts"
            const desc = match[1];
            const followerMatch = desc.match(/(\d+(?:\.\d+)?[KMB]?)\s*followers/i);
            const followingMatch = desc.match(/(\d+(?:\.\d+)?[KMB]?)\s*following/i);
            const postsMatch = desc.match(/(\d+(?:,\d+)*)\s*posts/i);
            
            if (followerMatch && followers === 0) followers = parseFormattedNumber(followerMatch[1]);
            if (followingMatch && following === 0) following = parseFormattedNumber(followingMatch[1]);
            if (postsMatch && posts === 0) posts = parseFormattedNumber(postsMatch[1]);
          }
        }
      });

      // Method 4: Extract profile image from various sources
      if (!profileImage) {
        const imagePatterns = [
          /<meta[^>]*property="og:image"[^>]*content="([^"]*)"[^>]*>/i,
          /<meta[^>]*name="twitter:image"[^>]*content="([^"]*)"[^>]*>/i,
          /"profile_pic_url":"([^"]*)"/.source,
          /"profile_pic_url_hd":"([^"]*)"/.source
        ];

        for (const pattern of imagePatterns) {
          const match = html.match(new RegExp(pattern, 'i'));
          if (match && match[1]) {
            profileImage = match[1].replace(/\\u[\dA-F]{4}/gi, (match) => 
              String.fromCharCode(parseInt(match.replace(/\\u/g, ''), 16))
            );
            break;
          }
        }
      }

      // Method 5: Try to extract from any script tags containing numbers
      if (followers === 0 || following === 0 || posts === 0) {
        const scriptTags = html.match(/<script[^>]*>[\s\S]*?<\/script>/gi) || [];
        
        scriptTags.forEach(script => {
          // Look for patterns like "edge_followed_by":{"count":12345}
          const followerPattern = /"edge_followed_by":\s*{\s*"count":\s*(\d+)/;
          const followingPattern = /"edge_follow":\s*{\s*"count":\s*(\d+)/;
          const postsPattern = /"edge_owner_to_timeline_media":\s*{\s*"count":\s*(\d+)/;

          if (followers === 0) {
            const match = script.match(followerPattern);
            if (match) followers = parseInt(match[1]);
          }
          
          if (following === 0) {
            const match = script.match(followingPattern);
            if (match) following = parseInt(match[1]);
          }
          
          if (posts === 0) {
            const match = script.match(postsPattern);
            if (match) posts = parseInt(match[1]);
          }
        });
      }

    } catch (error) {
      console.error('Error extracting Instagram data:', error);
    }

    return {
      url,
      username,
      followers,
      following,
      posts,
      profileImage,
      status: (followers > 0 || following > 0 || posts > 0) ? 'success' : 'error'
    };
  };

  const fetchProfileData = async (url: string): Promise<InstagramProfileData> => {
    const username = extractUsername(url);
    
    // Method 1: Try using a more reliable Instagram API service
    try {
      const rapidApiUrl = `https://instagram-scraper-2022.p.rapidapi.com/ig/info_username/${username}`;
      const rapidResponse = await fetch(`https://api.allorigins.win/get?url=${encodeURIComponent(rapidApiUrl)}`, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      });

      if (rapidResponse.ok) {
        const data = await rapidResponse.json();
        try {
          const apiData = JSON.parse(data.contents);
          if (apiData.result && apiData.result.user) {
            const user = apiData.result.user;
            return {
              url,
              username,
              followers: user.follower_count || 0,
              following: user.following_count || 0,
              posts: user.media_count || 0,
              profileImage: user.profile_pic_url || user.profile_pic_url_hd || '',
              status: 'success'
            };
          }
        } catch (e) {
          console.warn('Failed to parse API response:', e);
        }
      }
    } catch (error) {
      console.warn('API method failed:', error);
    }

    // Method 2: Try social-tracker.com with retry logic
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const socialTrackerUrl = `https://social-tracker.com/stats/instagram/follower/${username}`;
        const response = await fetch(`https://api.allorigins.win/get?url=${encodeURIComponent(socialTrackerUrl)}`, {
          method: 'GET',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          }
        });

        if (response.ok) {
          const data = await response.json();
          const html = data.contents;
          
          if (html && html.length > 500 && !html.includes('Connecting to Instagram')) {
            const profileData = extractSocialTrackerData(html, url, username);
            if (profileData.followers > 0 || profileData.following > 0 || profileData.posts > 0) {
              return profileData;
            }
          }
        }
        
        // Wait before retry
        if (attempt < 2) {
          await new Promise(resolve => setTimeout(resolve, 3000));
        }
      } catch (error) {
        console.warn(`Social tracker attempt ${attempt + 1} failed:`, error);
      }
    }

    // Method 3: Direct Instagram scraping with multiple proxies
    const proxies = [
      'https://api.allorigins.win/get?url=',
      'https://api.codetabs.com/v1/proxy?quest='
    ];

    for (const proxy of proxies) {
      try {
        const response = await fetch(proxy + encodeURIComponent(url), {
          method: 'GET',
          headers: {
            'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_7_1 like Mac OS X) AppleWebKit/605.1.15'
          }
        });

        if (!response.ok) continue;

        let html = '';
        if (proxy.includes('allorigins')) {
          const data = await response.json();
          html = data.contents;
        } else {
          html = await response.text();
        }

        if (html && html.length > 1000) {
          const result = extractInstagramData(html, url);
          if (result.followers > 0 || result.following > 0 || result.posts > 0) {
            return result;
          }
        }
      } catch (error) {
        console.warn(`Proxy ${proxy} failed:`, error);
        continue;
      }
    }

    // Return error state if all methods failed
    return {
      url,
      username,
      followers: 0,
      following: 0,
      posts: 0,
      profileImage: '',
      status: 'error'
    };
  };

  const processProfiles = async () => {
    const urlList = urls.split('\n')
      .map(url => url.trim())
      .filter(url => url.length > 0)
      .filter(url => url.includes('instagram.com'));

    if (urlList.length === 0) {
      toast({
        title: "No valid Instagram URLs",
        description: "Please enter valid Instagram profile URLs",
        variant: "destructive",
      });
      return;
    }

    setIsProcessing(true);
    setProgress(0);
    setCurrentIndex(0);
    setTotalProfiles(urlList.length);

    const initialProfiles: InstagramProfileData[] = urlList.map(url => ({
      url,
      username: extractUsername(url),
      followers: 0,
      following: 0,
      posts: 0,
      profileImage: '',
      status: 'pending'
    }));

    setProfiles(initialProfiles);

    for (let i = 0; i < urlList.length; i++) {
      setCurrentIndex(i + 1);
      setProgress(((i + 1) / urlList.length) * 100);

      try {
        const profileData = await fetchProfileData(urlList[i]);
        
        setProfiles(prev => prev.map((profile, index) => 
          index === i ? profileData : profile
        ));

        toast({
          title: "Profile processed",
          description: `Successfully processed @${profileData.username}`,
        });

        // Add delay between requests
        if (i < urlList.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 2000));
        }
      } catch (error) {
        console.error(`Error processing profile ${i + 1}:`, error);
        
        setProfiles(prev => prev.map((profile, index) => 
          index === i ? { ...profile, status: 'error' } : profile
        ));

        toast({
          title: "Error processing profile",
          description: `Failed to process profile ${i + 1}`,
          variant: "destructive",
        });
      }
    }

    setIsProcessing(false);
    toast({
      title: "Processing complete",
      description: `Processed ${urlList.length} Instagram profiles`,
    });
  };

  const exportToExcel = () => {
    if (profiles.length === 0) {
      toast({
        title: "No data to export",
        description: "Process some profiles first",
        variant: "destructive",
      });
      return;
    }

    const exportData = profiles.map(profile => ({
      'Instagram URL': profile.url,
      'Username': profile.username,
      'Followers': profile.followers,
      'Following': profile.following,
      'Posts': profile.posts,
      'Profile Image': profile.profileImage,
      'Status': profile.status
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Instagram Profiles');
    
    const excelBuffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const data = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    
    saveAs(data, `instagram_profiles_${new Date().toISOString().split('T')[0]}.xlsx`);
    
    toast({
      title: "Export successful",
      description: "Instagram profiles exported to Excel",
    });
  };

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      setUrls(text);
      toast({
        title: "File uploaded",
        description: "Instagram URLs loaded from file",
      });
    };
    reader.readAsText(file);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-pink-50 to-purple-50 dark:from-pink-950 dark:to-purple-950 p-4">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <Card className="bg-white/80 dark:bg-black/80 backdrop-blur-sm border-pink-200 dark:border-pink-800">
          <CardHeader className="text-center">
            <div className="flex items-center justify-center gap-3 mb-4">
              <div className="p-3 rounded-full bg-gradient-to-r from-pink-500 to-purple-500 text-white">
                <Camera size={32} />
              </div>
              <div>
                <CardTitle className="text-3xl font-bold bg-gradient-to-r from-pink-600 to-purple-600 bg-clip-text text-transparent">
                  The Hunter - Instagram
                </CardTitle>
                <CardDescription className="text-lg mt-2">
                  Extract Instagram profile data with precision and speed
                </CardDescription>
              </div>
            </div>
          </CardHeader>
        </Card>

        {/* Input Section */}
        <Card className="bg-white/80 dark:bg-black/80 backdrop-blur-sm border-pink-200 dark:border-pink-800">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-pink-700 dark:text-pink-300">
              <Camera size={20} />
              Target Instagram Profiles
            </CardTitle>
            <CardDescription>
              Enter Instagram profile URLs (one per line) or upload a text file
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Textarea
                placeholder="https://www.instagram.com/username1&#10;https://www.instagram.com/username2&#10;https://www.instagram.com/username3"
                value={urls}
                onChange={(e) => setUrls(e.target.value)}
                className="min-h-32 border-pink-200 dark:border-pink-800 focus:border-pink-400 dark:focus:border-pink-600"
              />
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="border-pink-200 hover:border-pink-400 text-pink-700 hover:text-pink-800 dark:border-pink-800 dark:hover:border-pink-600 dark:text-pink-300 dark:hover:text-pink-200"
                >
                  <Upload size={16} className="mr-2" />
                  Upload File
                </Button>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept=".txt"
                  className="hidden"
                />
              </div>
            </div>

            <Button
              onClick={processProfiles}
              disabled={isProcessing || !urls.trim()}
              className="w-full bg-gradient-to-r from-pink-500 to-purple-500 hover:from-pink-600 hover:to-purple-600 text-white shadow-lg"
            >
              {isProcessing ? (
                <>
                  <Play size={16} className="mr-2 animate-pulse" />
                  Processing {currentIndex}/{totalProfiles}...
                </>
              ) : (
                <>
                  <Camera size={16} className="mr-2" />
                  Hunt Instagram Profiles
                </>
              )}
            </Button>

            {isProcessing && (
              <div className="space-y-2">
                <Progress value={progress} className="h-2" />
                <p className="text-sm text-center text-muted-foreground">
                  Processing profile {currentIndex} of {totalProfiles} ({progress.toFixed(0)}%)
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Results Section */}
        {profiles.length > 0 && (
          <Card className="bg-white/80 dark:bg-black/80 backdrop-blur-sm border-pink-200 dark:border-pink-800">
            <CardHeader>
              <div className="flex justify-between items-center">
                <CardTitle className="flex items-center gap-2 text-pink-700 dark:text-pink-300">
                  <Camera size={20} />
                  Instagram Targets ({profiles.length})
                </CardTitle>
                <Button
                  onClick={exportToExcel}
                  variant="outline"
                  className="border-pink-200 hover:border-pink-400 text-pink-700 hover:text-pink-800 dark:border-pink-800 dark:hover:border-pink-600 dark:text-pink-300 dark:hover:text-pink-200"
                >
                  <FileDown size={16} className="mr-2" />
                  Export Excel
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Profile</TableHead>
                      <TableHead>Username</TableHead>
                      <TableHead>Followers</TableHead>
                      <TableHead>Following</TableHead>
                      <TableHead>Posts</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {profiles.map((profile, index) => (
                      <TableRow key={index}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            {profile.profileImage ? (
                              <img
                                src={profile.profileImage}
                                alt={`${profile.username} profile`}
                                className="w-10 h-10 rounded-full object-cover border-2 border-pink-200 dark:border-pink-800"
                                onError={(e) => {
                                  e.currentTarget.src = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAiIGhlaWdodD0iNDAiIHZpZXdCb3g9IjAgMCA0MCA0MCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj4KPGNpcmNsZSBjeD0iMjAiIGN5PSIyMCIgcj0iMjAiIGZpbGw9IiNmM2Y0ZjYiLz4KPHN2ZyB3aWR0aD0iMjQiIGhlaWdodD0iMjQiIHZpZXdCb3g9IjAgMCAyNCAyNCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIiB4PSI4IiB5PSI4Ij4KPHBhdGggZD0iTTIwIDIxVjE5QTQgNCAwIDAgMCAxNiAxNUg4QTQgNCAwIDAgMCA0IDE5VjIxIiBzdHJva2U9IiM5Y2EzYWYiIHN0cm9rZS13aWR0aD0iMiIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIiBzdHJva2UtbGluZWpvaW49InJvdW5kIi8+CjxjaXJjbGUgY3g9IjEyIiBjeT0iMTEiIHI9IjQiIHN0cm9rZT0iIzljYTNhZiIgc3Ryb2tlLXdpZHRoPSIyIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz4KPC9zdmc+Cjwvc3ZnPgo=';
                                }}
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-full bg-pink-100 dark:bg-pink-900 border-2 border-pink-200 dark:border-pink-800 flex items-center justify-center">
                                <Image size={16} className="text-pink-500 dark:text-pink-400" />
                              </div>
                            )}
                            <a
                              href={profile.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-pink-600 hover:text-pink-800 dark:text-pink-400 dark:hover:text-pink-200 hover:underline text-sm max-w-[200px] truncate"
                            >
                              {profile.url}
                            </a>
                          </div>
                        </TableCell>
                        <TableCell className="font-medium">@{profile.username}</TableCell>
                        <TableCell>{formatNumber(profile.followers)}</TableCell>
                        <TableCell>{formatNumber(profile.following)}</TableCell>
                        <TableCell>{formatNumber(profile.posts)}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              profile.status === 'success' ? 'default' :
                              profile.status === 'error' ? 'destructive' :
                              'secondary'
                            }
                            className={
                              profile.status === 'success' ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200' :
                              profile.status === 'error' ? 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200' :
                              'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200'
                            }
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

export default InstagramHunter;
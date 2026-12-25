import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/client/components/ui/table";
import { tableQueryOptions } from "@/client/features/search-performance/searchPerformanceQueries";

/**
 * Searches containing the keyword that already showed the user's own site, from
 * their Search Console. Free, so it stands in when paid keyword data can't load.
 */
export function OwnGoogleKeywords({
  projectId,
  keyword,
}: {
  projectId: string;
  keyword: string;
}) {
  const query = useQuery(
    tableQueryOptions(projectId, "query", 1, 25, {
      searchType: "web",
      dateRange: "last_3_months",
      queryFilter: { operator: "contains", expression: keyword.toLowerCase() },
    }),
  );
  // Not connected: the free tool cards above already offer to connect Google.
  if (!query.data?.connected) return null;
  const { rows } = query.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Your own Google searches with “{keyword}”</h2>
        </CardTitle>
        <CardDescription>
          Real numbers from your Search Console for the last 3 months. Free.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Your site didn't show up in Google for any search with this word. A
            page about it could be a new opportunity.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Search</TableHead>
                <TableHead className="text-right">Clicks</TableHead>
                <TableHead className="text-right">Times shown</TableHead>
                <TableHead className="text-right">Average position</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.key}>
                  <TableCell className="whitespace-normal">{row.key}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.clicks.toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.impressions.toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {row.position.toFixed(1)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Link
          to="/p/$projectId/search-performance"
          params={{ projectId }}
          className="mt-4 inline-block text-sm font-medium text-primary hover:underline"
        >
          See all my Google searches
        </Link>
      </CardContent>
    </Card>
  );
}

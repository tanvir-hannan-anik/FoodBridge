"""Graph DB: sync the donation network to Neo4j for graph analytics.

(:Donor)-[:POSTED]->(:Donation)-[:SERVED]->(:NGO), (:Volunteer)-[:DELIVERED]->(:Donation),
(:Donation)-[:IN_AREA]->(:Area). Only ids, roles, areas, categories, statuses and meals are
synced — no names, phones, emails or addresses. Example query, NGOs served by the most donors:
    MATCH (d:Donor)-[:POSTED]->(:Donation)-[:SERVED]->(n:NGO) RETURN n.id, count(DISTINCT d) ORDER BY 2 DESC

    NEO4J_URI=bolt://localhost:7687 NEO4J_PASSWORD=... DATABASE_URL=... python -m foodbridge_data.storage.graph_neo4j
"""

from __future__ import annotations

from neo4j import GraphDatabase

from ..config import NEO4J_PASSWORD, NEO4J_URI, NEO4J_USER
from ..extract import _query

ROWS_SQL = """
SELECT d.id::text AS donation_id, d.donor_id::text AS donor_id, d.ngo_id::text AS ngo_id, d.volunteer_id::text AS volunteer_id,
       d.category, d.status, coalesce(d.meals_estimate, 0) AS meals, coalesce(nullif(trim(u.area), ''), 'Unknown') AS area
FROM donations d JOIN users u ON u.id = d.donor_id
"""

MERGE_CYPHER = """
UNWIND $rows AS r
MERGE (donation:Donation {id: r.donation_id}) SET donation.category = r.category, donation.status = r.status, donation.meals = r.meals
MERGE (donor:Donor {id: r.donor_id}) MERGE (donor)-[:POSTED]->(donation)
MERGE (area:Area {name: r.area}) MERGE (donation)-[:IN_AREA]->(area)
FOREACH (_ IN CASE WHEN r.ngo_id IS NULL THEN [] ELSE [1] END | MERGE (ngo:NGO {id: r.ngo_id}) MERGE (donation)-[:SERVED]->(ngo))
FOREACH (_ IN CASE WHEN r.volunteer_id IS NULL THEN [] ELSE [1] END | MERGE (v:Volunteer {id: r.volunteer_id}) MERGE (v)-[:DELIVERED]->(donation))
"""


def sync() -> int:
    rows = _query(ROWS_SQL).to_dict("records")
    with GraphDatabase.driver(NEO4J_URI, auth=(NEO4J_USER, NEO4J_PASSWORD)) as driver:
        driver.execute_query("CREATE CONSTRAINT donation_id IF NOT EXISTS FOR (d:Donation) REQUIRE d.id IS UNIQUE")
        for start in range(0, len(rows), 1000):
            driver.execute_query(MERGE_CYPHER, rows=rows[start : start + 1000])
    return len(rows)


if __name__ == "__main__":
    print(f"synced {sync()} donations to Neo4j")
